package main

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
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

type subjectAccessRejectedError struct {
	status string
	body   []byte
}

func (e *subjectAccessRejectedError) Error() string {
	return fmt.Sprintf("log-service rejected subject access with %s: %s", e.status, e.body)
}

// logSubjectAccess posts the DSAR trail after the DC app has completed successfully. On failure it replaces the
// computed result with the error, so a run whose access was not logged never delivers its output.
func logSubjectAccess(args []string) error {
	if len(args) != 5 {
		return fmt.Errorf("usage: subject-access <url> <algorithmId> <runId> <eventsUrl> <resultPath>")
	}
	endpoint, algorithmID, runID, eventsURL, resultPath := args[0], args[1], args[2], args[3], args[4]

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
	return errors.Join(err, writeFailure(resultPath, err))
}

func readSubjectIDs(r io.Reader) ([]string, error) {
	var ids []string
	if err := json.NewDecoder(r).Decode(&ids); err != nil {
		return nil, fmt.Errorf("parse subject ids: %w", err)
	}
	return ids, nil
}

func writeFailure(path string, cause error) error {
	failure, err := json.Marshal(map[string]string{"error": cause.Error()})
	if err != nil {
		return fmt.Errorf("encode failure result: %w", err)
	}
	if err := os.WriteFile(path, append(failure, '\n'), 0o644); err != nil {
		return fmt.Errorf("replace result: %w", err)
	}
	return nil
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
		err := postSubjectAccess(ctx, endpoint, body)
		if err == nil {
			return nil
		}
		var rejected *subjectAccessRejectedError
		if attempt >= subjectAccessAttempts || ctx.Err() != nil || errors.As(err, &rejected) {
			return err
		}
		time.Sleep(time.Duration(attempt) * time.Second)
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

func postSubjectAccess(ctx context.Context, endpoint string, body []byte) error {
	ctx, cancel := context.WithTimeout(ctx, subjectAccessTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("build subject access request: %w", err)
	}
	// HTTP APIs pick base64 delivery from the content type; application/json would corrupt the gzip bytes.
	req.Header.Set("Content-Type", "application/gzip")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return fmt.Errorf("post subject access: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode >= http.StatusOK && resp.StatusCode < http.StatusMultipleChoices {
		return nil
	}
	respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
	if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= http.StatusInternalServerError {
		return fmt.Errorf("log-service returned %s: %s", resp.Status, respBody)
	}
	return &subjectAccessRejectedError{status: resp.Status, body: respBody}
}
