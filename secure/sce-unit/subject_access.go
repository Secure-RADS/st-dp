package main

import (
	"fmt"

	sharedlog "github.com/Secure-RADS/st-dp/packages/go-common/log"
)

// logSubjectAccess reports a failure to telemetry-service under its own event, so it can be told apart from other
// failed runs.
func logSubjectAccess(accessLog, timelineLog *sharedlog.Client, algorithmID, runID string, subjectIDs []string) error {
	err := accessLog.SendSubjectAccess(algorithmID, runID, subjectIDs)
	if err == nil {
		return nil
	}
	timelineLog.EmitEvent(algorithmID, &runID, sharedlog.EventSubjectAccessFailed, map[string]any{
		"error":    err.Error(),
		"subjects": len(subjectIDs),
	})
	return fmt.Errorf("log subject access: %w", err)
}
