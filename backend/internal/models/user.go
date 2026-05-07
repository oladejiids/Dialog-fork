package models

import (
	"time"
)

// User represents an account in the system.
type User struct {
	ID           string     `gorm:"type:char(36);primaryKey" json:"id"`
	Email        string     `gorm:"uniqueIndex;size:255;not null" json:"email"`
	Name         string     `gorm:"size:255;not null" json:"name"`
	AvatarURL    *string    `gorm:"size:1024" json:"avatarUrl,omitempty"`
	LastAuthedAt *time.Time `gorm:"index" json:"lastAuthedAt,omitempty"`

	// Billing profile — populates the FROM block of generated invoices and
	// the contractor-facing payment instructions. All fields are optional;
	// when missing, the invoice falls back to placeholders so the
	// contractor knows what to fill in before submitting.
	Phone             *string `gorm:"size:64" json:"phone,omitempty"`
	BillingAddress    *string `gorm:"type:text" json:"billingAddress,omitempty"`
	BillingIdentifier *string `gorm:"size:128" json:"billingIdentifier,omitempty"` // free-form ID printed under the contact block (e.g. tax ID, registration number)
	BillingSocial     *string `gorm:"size:128" json:"billingSocial,omitempty"`     // optional handle (e.g. Discord/Telegram username)
	SignatureURL      *string `gorm:"size:1024" json:"signatureUrl,omitempty"`     // image URL rendered above the contractor's printed name on invoices

	// Crypto / payment instructions — copied onto every invoice rendered
	// for this user. Defaults align with the current contractor template
	// (USDC on Solana, paid 1:1 against USD).
	PaymentMethod *string `gorm:"size:128" json:"paymentMethod,omitempty"` // e.g. "Cryptocurrency (stablecoin)"
	WalletAsset   *string `gorm:"size:32" json:"walletAsset,omitempty"`    // e.g. "USDC"
	WalletNetwork *string `gorm:"size:64" json:"walletNetwork,omitempty"`  // e.g. "SOL - Solana"
	WalletAddress *string `gorm:"size:255" json:"walletAddress,omitempty"`

	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}
