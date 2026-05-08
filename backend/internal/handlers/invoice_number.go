package handlers

// Invoice-number allocator for the rebuilt contractor invoice template.
//
// Allocates a per-team-per-year sequential ordinal and formats it as
// "YYYY-NNN" to match the existing manual invoices ("2026-001"). Allocation
// runs inside a transaction with a row-level lock so concurrent invoice
// generations can't pick the same ordinal.

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const invoiceNumberFormat = "%04d-%03d"

// allocateInvoiceNumber returns the next "YYYY-NNN" string for the given
// team and year, bumping the sequence under a row lock. Idempotent against
// duplicate retries: if the formatted result already exists on a draft for
// this team it skips ahead until it finds an unused value.
func (h *Handler) allocateInvoiceNumber(teamID string, issueDate time.Time) (string, error) {
	teamID = strings.TrimSpace(teamID)
	if teamID == "" {
		return "", errors.New("teamID is required")
	}
	year := issueDate.Year()

	var allocated string
	txErr := h.DB.Transaction(func(tx *gorm.DB) error {
		var seq models.TeamInvoiceNumberSequence
		err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("team_id = ? AND year = ?", teamID, year).
			First(&seq).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			seq = models.TeamInvoiceNumberSequence{TeamID: teamID, Year: year, NextOrdinal: 1}
			if err := tx.Create(&seq).Error; err != nil {
				return err
			}
		} else if err != nil {
			return err
		}

		// Skip past any ordinal that's already in use (defensive — a manual
		// import or a half-rolled-back draft could have left a row).
		ordinal := seq.NextOrdinal
		for {
			candidate := fmt.Sprintf(invoiceNumberFormat, year, ordinal)
			var existing int64
			if err := tx.Model(&models.TeamInvoiceDraft{}).
				Where("team_id = ? AND invoice_number = ?", teamID, candidate).
				Count(&existing).Error; err != nil {
				return err
			}
			if existing == 0 {
				allocated = candidate
				break
			}
			ordinal++
		}

		if err := tx.Model(&models.TeamInvoiceNumberSequence{}).
			Where("team_id = ? AND year = ?", teamID, year).
			Update("next_ordinal", ordinal+1).Error; err != nil {
			return err
		}
		return nil
	})
	if txErr != nil {
		return "", txErr
	}
	return allocated, nil
}
