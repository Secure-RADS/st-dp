package log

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
	subjectAccessTimeout = 30 * time.Second
	// Caps what a log-service outage can add to a run, across all attempts.
	subjectAccessDeadline = 60 * time.Second
	subjectAccessAttempts = 3
	// API Gateway base64-encodes the body, so 4.5 MB reaches Lambda's 6 MB request limit. About 210K UUIDs.
	subjectAccessMaxBody = 4_500_000
)

var subjectAccessBackoff = time.Second

type subjectAccessRejectedError struct {
	status string
	body   []byte
}

func (e *subjectAccessRejectedError) Error() string {
	return fmt.Sprintf("log-service rejected subject access with %s: %s", e.status, e.body)
}

// SendSubjectAccess records every data subject of a run in one gzip request. Each attempt sends the same bytes, so
// log-service treats a repeat as a resend rather than a second access.
func (c *Client) SendSubjectAccess(algorithmID, runID string, dataSubjectIDs []string) error {
	if len(dataSubjectIDs) == 0 {
		return nil
	}
	if c == nil || c.Host == "" {
		return errors.New("log-service host is not configured")
	}

	body, err := subjectAccessBody(algorithmID, runID, dataSubjectIDs)
	if err != nil {
		return err
	}
	if len(body) > subjectAccessMaxBody {
		return fmt.Errorf("subject access for %d data subjects is %d bytes compressed, above the %d byte limit",
			len(dataSubjectIDs), len(body), subjectAccessMaxBody)
	}

	ctx, cancel := context.WithTimeout(context.Background(), subjectAccessDeadline)
	defer cancel()
	for attempt := 1; ; attempt++ {
		err := c.postSubjectAccess(ctx, body)
		if err == nil {
			return nil
		}
		var rejected *subjectAccessRejectedError
		if attempt >= subjectAccessAttempts || ctx.Err() != nil || errors.As(err, &rejected) {
			return err
		}
		time.Sleep(time.Duration(attempt) * subjectAccessBackoff)
	}
}

func subjectAccessBody(algorithmID, runID string, dataSubjectIDs []string) ([]byte, error) {
	var body bytes.Buffer
	zw := gzip.NewWriter(&body)
	err := json.NewEncoder(zw).Encode(struct {
		AlgorithmID    string   `json:"algorithmId"`
		RunID          string   `json:"runId"`
		DataSubjectIDs []string `json:"dataSubjectIds"`
		Timestamp      string   `json:"timestamp"`
	}{algorithmID, runID, dataSubjectIDs, time.Now().UTC().Format(time.RFC3339Nano)})
	if err != nil {
		return nil, fmt.Errorf("encode subject access: %w", err)
	}
	if err := zw.Close(); err != nil {
		return nil, fmt.Errorf("compress subject access: %w", err)
	}
	return body.Bytes(), nil
}

func (c *Client) postSubjectAccess(ctx context.Context, body []byte) error {
	ctx, cancel := context.WithTimeout(ctx, subjectAccessTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://"+strings.TrimRight(c.Host, "/")+"/subject-access", bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("build subject access request: %w", err)
	}
	// HTTP APIs pick base64 delivery from the content type; application/json would corrupt the gzip bytes.
	req.Header.Set("Content-Type", "application/gzip")
	if token := c.currentToken(); token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}

	client := c.HTTPClient
	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("post subject access: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode >= http.StatusOK && resp.StatusCode < http.StatusMultipleChoices {
		return nil
	}
	respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
	if retryableStatus(resp.StatusCode) {
		return fmt.Errorf("log-service returned %s: %s", resp.Status, respBody)
	}
	return &subjectAccessRejectedError{status: resp.Status, body: respBody}
}

func retryableStatus(code int) bool {
	return code == http.StatusRequestTimeout || code == http.StatusTooManyRequests || code >= http.StatusInternalServerError
}
