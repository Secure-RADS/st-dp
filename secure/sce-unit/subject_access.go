package main

import (
	"fmt"

	sharedlog "github.com/Secure-RADS/st-dp/packages/go-common/log"
	"github.com/Secure-RADS/st-dp/packages/go-common/subjectaccess"
)

// logSubjectAccess reports a failure to telemetry-service under its own event, so it can be told apart from other
// failed runs.
func logSubjectAccess(cfg runConfig, timelineLog *sharedlog.Client, runID string, subjectIDs []string) error {
	client := subjectaccess.Client{Host: cfg.LogHost, HTTPClient: cfg.logSvc().client(), Token: CurrentAccessToken}
	err := client.Send(cfg.AlgorithmId, runID, subjectIDs)
	if err == nil {
		return nil
	}
	timelineLog.EmitEvent(cfg.AlgorithmId, &runID, sharedlog.EventSubjectAccessFailed, map[string]any{
		"error":    err.Error(),
		"subjects": len(subjectIDs),
	})
	return fmt.Errorf("log subject access: %w", err)
}
