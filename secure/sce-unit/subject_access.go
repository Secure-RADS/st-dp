package main

import (
	"log"

	sharedlog "github.com/Secure-RADS/st-dp/packages/go-common/log"
)

// logSubjectAccess never fails the run. The enclave console is lost when the host terminates, so a failure is
// also reported to telemetry-service.
func logSubjectAccess(accessLog, timelineLog *sharedlog.Client, algorithmID, runID string, subjectIDs []string) {
	err := accessLog.SendSubjectAccess(algorithmID, runID, subjectIDs)
	if err == nil {
		return
	}
	log.Printf("sce-unit: subject access logging failed: %v", err)
	timelineLog.EmitEvent(algorithmID, &runID, sharedlog.EventSubjectAccessFailed, map[string]any{
		"error":    err.Error(),
		"subjects": len(subjectIDs),
	})
}
