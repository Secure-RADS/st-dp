package main

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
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

var subjectAccessClient = &http.Client{
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

// logSubjectAccess posts the DSAR trail after the DC app has completed successfully. userdata withholds the computed
// result when it fails.
func logSubjectAccess(args []string) error {
	if len(args) != 4 {
		return fmt.Errorf("usage: subject-access <url> <algorithmId> <runId> <eventsUrl>")
	}
	endpoint, algorithmID, runID, eventsURL := args[0], args[1], args[2], args[3]

	subjectIDs, err := readSubjectIDs(os.Stdin)
	if err == nil {
		err = sendSubjectAccess(endpoint, algorithmID, runID, subjectIDs)
	}
	if err == nil {
		return nil
	}

	err = fmt.Errorf("log subject access: %w", err)
	detail := map[string]any{"error": err.Error(), "subjects": len(subjectIDs)}
	if eventErr := postCheckpoint(eventsURL, algorithmID, runID, "subject-access-failed", detail); eventErr != nil {
		fmt.Fprintf(os.Stderr, "subject-access: %v\n", eventErr)
	}
	return err
}

func readSubjectIDs(r io.Reader) ([]string, error) {
	var ids []string
	if err := json.NewDecoder(r).Decode(&ids); err != nil {
		return nil, fmt.Errorf("parse subject ids: %w", err)
	}
	return ids, nil
}

// sendSubjectAccess records every data subject of a run in one gzip request. Each attempt sends the same bytes, so
// log-service treats a repeat as a resend rather than a second access.
func sendSubjectAccess(endpoint, algorithmID, runID string, subjectIDs []string) error {
	if len(subjectIDs) == 0 {
		return nil
	}

	body, err := subjectAccessBody(algorithmID, runID, subjectIDs)
	if err != nil {
		return err
	}
	if len(body) > subjectAccessMaxBody {
		return fmt.Errorf("subject access for %d data subjects is %d bytes compressed, above the %d byte limit",
			len(subjectIDs), len(body), subjectAccessMaxBody)
	}

	ctx, cancel := context.WithTimeout(context.Background(), subjectAccessDeadline)
	defer cancel()
	for attempt := 1; ; attempt++ {
		retry, err := postSubjectAccess(ctx, endpoint, body)
		if attempt >= subjectAccessAttempts || ctx.Err() != nil || !retry {
			return err
		}
		timer := time.NewTimer(time.Duration(attempt) * time.Second)
		select {
		case <-ctx.Done():
			timer.Stop()
			return err
		case <-timer.C:
		}
	}
}

func subjectAccessBody(algorithmID, runID string, subjectIDs []string) ([]byte, error) {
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

func postSubjectAccess(ctx context.Context, endpoint string, body []byte) (bool, error) {
	ctx, cancel := context.WithTimeout(ctx, subjectAccessTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return false, fmt.Errorf("build subject access request: %w", err)
	}
	// HTTP APIs pick base64 delivery from the content type; application/json would corrupt the gzip bytes.
	req.Header.Set("Content-Type", "application/gzip")

	resp, err := subjectAccessClient.Do(req)
	if err != nil {
		return true, fmt.Errorf("post subject access: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusAccepted {
		return false, nil
	}
	retry := resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= http.StatusInternalServerError
	respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
	return retry, fmt.Errorf("log-service returned %s: %s", resp.Status, respBody)
}
