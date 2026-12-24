package main

import (
	"encoding/json"
	"fmt"
	"os"

	sharedlog "github.com/Secure-RADS/st-dp/packages/go-common/log"
	"github.com/Secure-RADS/st-dp/packages/go-common/subjectaccess"
)

// logSubjectAccess posts the DSAR trail after the DC app has completed successfully. userdata withholds the computed
// result when it fails.
func logSubjectAccess(args []string) error {
	if len(args) != 4 {
		return fmt.Errorf("usage: subject-access <logHost> <algorithmId> <runId> <telemetryHost>")
	}
	logHost, algorithmID, runID, telemetryHost := args[0], args[1], args[2], args[3]

	var subjectIDs []string
	err := json.NewDecoder(os.Stdin).Decode(&subjectIDs)
	if err != nil {
		err = fmt.Errorf("parse subject ids: %w", err)
	} else {
		client := subjectaccess.Client{Host: logHost}
		err = client.Send(algorithmID, runID, subjectIDs)
	}
	if err == nil {
		return nil
	}

	timelineLog := sharedlog.Client{Host: telemetryHost}
	timelineLog.EmitEvent(algorithmID, &runID, sharedlog.EventSubjectAccessFailed, map[string]any{
		"error":    err.Error(),
		"subjects": len(subjectIDs),
	})
	return fmt.Errorf("log subject access: %w", err)
}
