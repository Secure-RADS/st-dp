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
	"time"

	sharedlog "github.com/Secure-RADS/st-dp/packages/go-common/log"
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

// logSubjectAccess reports a failure to telemetry-service under its own event, so it can be told apart from other
// failed runs.
func logSubjectAccess(cfg runConfig, timelineLog *sharedlog.Client, runID string, subjectIDs []string) error {
	err := sendSubjectAccess(cfg, runID, subjectIDs)
	if err == nil {
		return nil
	}
	timelineLog.EmitEvent(cfg.AlgorithmId, &runID, sharedlog.EventSubjectAccessFailed, map[string]any{
		"error":    err.Error(),
		"subjects": len(subjectIDs),
	})
	return fmt.Errorf("log subject access: %w", err)
}

// sendSubjectAccess records every data subject of a run in one gzip request. Each attempt sends the same bytes, so
// log-service treats a repeat as a resend rather than a second access.
func sendSubjectAccess(cfg runConfig, runID string, subjectIDs []string) error {
	if len(subjectIDs) == 0 {
		return nil
	}
	if cfg.LogHost == "" {
		return errors.New("log-service host is not configured")
	}

	body, err := subjectAccessBody(cfg.AlgorithmId, runID, subjectIDs)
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
		err := postSubjectAccess(ctx, cfg, body)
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

func postSubjectAccess(ctx context.Context, cfg runConfig, body []byte) error {
	accessToken, ok := CurrentAccessToken()
	if !ok {
		return errors.New("post subject access: no access token")
	}

	ctx, cancel := context.WithTimeout(ctx, subjectAccessTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://"+cfg.LogHost+"/subject-access", bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("build subject access request: %w", err)
	}
	// HTTP APIs pick base64 delivery from the content type; application/json would corrupt the gzip bytes.
	req.Header.Set("Content-Type", "application/gzip")
	req.Header.Set("Authorization", "Bearer "+accessToken)

	resp, err := cfg.logSvc().client().Do(req)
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
