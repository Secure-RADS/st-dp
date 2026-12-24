package subjectaccess

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

const (
	// API Gateway gives up on log-service after 30 s, so waiting longer cannot succeed.
	requestTimeout = 30 * time.Second
	// Caps what a log-service outage can add to a run, across all attempts.
	sendDeadline = 60 * time.Second
	maxAttempts  = 3
	// API Gateway base64-encodes the body, so 4.5 MB reaches Lambda's 6 MB request limit. About 210K UUIDs.
	maxBody = 4_500_000
)

type Client struct {
	Host       string
	HTTPClient *http.Client
	// Token is read on every attempt, so a refreshed token is picked up. Nil sends the request unauthenticated.
	Token func() (string, bool)
}

// Send records every data subject of a run in one gzip request. Each attempt sends the same bytes, so log-service
// treats a repeat as a resend rather than a second access.
func (c *Client) Send(algorithmID, runID string, subjectIDs []string) error {
	if len(subjectIDs) == 0 {
		return nil
	}
	if c.Host == "" {
		return errors.New("log-service host is not configured")
	}

	body, err := encode(algorithmID, runID, subjectIDs)
	if err != nil {
		return err
	}
	if len(body) > maxBody {
		return fmt.Errorf("subject access for %d data subjects is %d bytes compressed, above the %d byte limit",
			len(subjectIDs), len(body), maxBody)
	}

	ctx, cancel := context.WithTimeout(context.Background(), sendDeadline)
	defer cancel()
	for attempt := 1; ; attempt++ {
		retry, err := c.post(ctx, body)
		if err == nil || !retry || attempt >= maxAttempts {
			return err
		}
		select {
		case <-ctx.Done():
			return err
		case <-time.After(time.Duration(attempt) * time.Second):
		}
	}
}

// UniqueIDs drops empty and repeated ids, keeping the order PDM returned them in.
func UniqueIDs(ids []string) []string {
	seen := make(map[string]struct{}, len(ids))
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		if id == "" {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	return out
}

func encode(algorithmID, runID string, subjectIDs []string) ([]byte, error) {
	var body bytes.Buffer
	zw := gzip.NewWriter(&body)
	err := json.NewEncoder(zw).Encode(struct {
		AlgorithmID    string   `json:"algorithmId"`
		RunID          string   `json:"runId"`
		DataSubjectIDs []string `json:"dataSubjectIds"`
		Timestamp      string   `json:"timestamp"`
	}{algorithmID, runID, subjectIDs, time.Now().UTC().Format(time.RFC3339Nano)})
	if err != nil {
		return nil, fmt.Errorf("encode subject access: %w", err)
	}
	if err := zw.Close(); err != nil {
		return nil, fmt.Errorf("compress subject access: %w", err)
	}
	return body.Bytes(), nil
}

// post reports whether a failed attempt is worth repeating.
func (c *Client) post(ctx context.Context, body []byte) (bool, error) {
	ctx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://"+strings.TrimRight(c.Host, "/")+"/subject-access", bytes.NewReader(body))
	if err != nil {
		return false, fmt.Errorf("build subject access request: %w", err)
	}
	// HTTP APIs pick base64 delivery from the content type; application/json would corrupt the gzip bytes.
	req.Header.Set("Content-Type", "application/gzip")
	if c.Token != nil {
		token, ok := c.Token()
		if !ok {
			return true, errors.New("post subject access: no access token")
		}
		req.Header.Set("Authorization", "Bearer "+token)
	}

	client := c.HTTPClient
	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		return true, fmt.Errorf("post subject access: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusAccepted {
		return false, nil
	}
	respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
	retry := resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= http.StatusInternalServerError
	return retry, fmt.Errorf("log-service returned %s: %s", resp.Status, respBody)
}
