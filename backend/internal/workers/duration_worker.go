package workers

import (
	"log/slog"
	"sync"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/services"
	"github.com/google/uuid"
)

// DurationWorker handles asynchronous duration calculations for ended calls
type DurationWorker struct {
	activityService *services.ActivityService
	queue           chan uuid.UUID
	wg              sync.WaitGroup
	workers         int
	maxRetries      int
}

// NewDurationWorker creates a new duration calculation worker
func NewDurationWorker(activityService *services.ActivityService, workers int) *DurationWorker {
	if workers <= 0 {
		workers = 2 // Default to 2 concurrent workers
	}

	return &DurationWorker{
		activityService: activityService,
		queue:           make(chan uuid.UUID, 100), // Buffer up to 100 pending calculations
		workers:         workers,
		maxRetries:      3,
	}
}

// Start begins processing duration calculation jobs
func (w *DurationWorker) Start() {
	slog.Info("Starting duration calculation worker", "workers", w.workers)

	for i := 0; i < w.workers; i++ {
		w.wg.Add(1)
		go w.worker(i)
	}
}

// Stop gracefully shuts down the worker
func (w *DurationWorker) Stop() {
	slog.Info("Stopping duration calculation worker")
	close(w.queue)
	w.wg.Wait()
	slog.Info("Duration calculation worker stopped")
}

// QueueCalculation adds a call to the duration calculation queue
func (w *DurationWorker) QueueCalculation(callID uuid.UUID) {
	select {
	case w.queue <- callID:
		slog.Info("Queued duration calculation", "callID", callID)
	default:
		slog.Warn("Duration calculation queue is full, dropping job", "callID", callID)
	}
}

// worker processes duration calculation jobs from the queue
func (w *DurationWorker) worker(id int) {
	defer w.wg.Done()

	slog.Info("Duration calculation worker started", "workerID", id)

	for callID := range w.queue {
		w.processJob(callID)
	}

	slog.Info("Duration calculation worker stopped", "workerID", id)
}

// processJob calculates durations for a single call with retry logic
func (w *DurationWorker) processJob(callID uuid.UUID) {
	var lastErr error

	for attempt := 1; attempt <= w.maxRetries; attempt++ {
		err := w.activityService.CalculateCallDurations(callID)
		if err == nil {
			slog.Info("Duration calculation completed successfully",
				"callID", callID,
				"attempt", attempt,
			)
			return
		}

		lastErr = err
		slog.Error("Duration calculation failed",
			"callID", callID,
			"attempt", attempt,
			"maxRetries", w.maxRetries,
			"err", err,
		)

		// Exponential backoff before retry
		if attempt < w.maxRetries {
			backoff := time.Duration(attempt) * 2 * time.Second
			time.Sleep(backoff)
		}
	}

	slog.Error("Duration calculation failed after all retries",
		"callID", callID,
		"maxRetries", w.maxRetries,
		"lastError", lastErr,
	)
}
