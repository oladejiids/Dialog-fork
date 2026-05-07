package handlers

// Billing-profile endpoints for invoice generation (Wave 2).
//
//   GET    /me/billing-profile               — current user's FROM block + payment instructions
//   PATCH  /me/billing-profile               — update the same fields
//   GET    /teams/:teamId/billing-profile    — team's BILL TO block
//   PATCH  /teams/:teamId/billing-profile    — update the same fields
//
// All fields on both sides are optional. Empty strings clear the value;
// nil leaves it untouched. Team-level endpoints are gated by
// requireTeamOwnerOrAdmin so contractors can't rewrite their own team's
// billing details.

import (
	"net/http"
	"strings"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type userBillingProfileResponse struct {
	Phone             *string `json:"phone,omitempty"`
	BillingAddress    *string `json:"billingAddress,omitempty"`
	BillingIdentifier *string `json:"billingIdentifier,omitempty"`
	BillingSocial     *string `json:"billingSocial,omitempty"`
	SignatureURL      *string `json:"signatureUrl,omitempty"`
	PaymentMethod     *string `json:"paymentMethod,omitempty"`
	WalletAsset       *string `json:"walletAsset,omitempty"`
	WalletNetwork     *string `json:"walletNetwork,omitempty"`
	WalletAddress     *string `json:"walletAddress,omitempty"`
}

func userBillingFromModel(u *models.User) userBillingProfileResponse {
	return userBillingProfileResponse{
		Phone:             u.Phone,
		BillingAddress:    u.BillingAddress,
		BillingIdentifier: u.BillingIdentifier,
		BillingSocial:     u.BillingSocial,
		SignatureURL:      u.SignatureURL,
		PaymentMethod:     u.PaymentMethod,
		WalletAsset:       u.WalletAsset,
		WalletNetwork:     u.WalletNetwork,
		WalletAddress:     u.WalletAddress,
	}
}

// GetUserBillingProfile returns the calling user's billing profile.
func (h *Handler) GetUserBillingProfile(c *gin.Context) {
	userID := currentUserID(c)
	if userID == "" {
		respondError(c, http.StatusUnauthorized, "unauthorized")
		return
	}
	var user models.User
	if err := h.DB.Where("id = ?", userID).First(&user).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error loading user")
		return
	}
	c.JSON(http.StatusOK, userBillingFromModel(&user))
}

// PatchUserBillingProfile updates the calling user's billing profile.
//
// JSON body fields are optional pointers — omitted fields are not changed,
// fields with an empty string are cleared (set to nil), fields with a value
// are saved.
func (h *Handler) PatchUserBillingProfile(c *gin.Context) {
	userID := currentUserID(c)
	if userID == "" {
		respondError(c, http.StatusUnauthorized, "unauthorized")
		return
	}

	var body struct {
		Phone             *string `json:"phone"`
		BillingAddress    *string `json:"billingAddress"`
		BillingIdentifier *string `json:"billingIdentifier"`
		BillingSocial     *string `json:"billingSocial"`
		SignatureURL      *string `json:"signatureUrl"`
		PaymentMethod     *string `json:"paymentMethod"`
		WalletAsset       *string `json:"walletAsset"`
		WalletNetwork     *string `json:"walletNetwork"`
		WalletAddress     *string `json:"walletAddress"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid JSON")
		return
	}

	updates := map[string]any{}
	addOptional := func(col string, ptr *string) {
		if ptr == nil {
			return
		}
		trimmed := strings.TrimSpace(*ptr)
		if trimmed == "" {
			updates[col] = gorm.Expr("NULL")
		} else {
			updates[col] = trimmed
		}
	}
	addOptional("phone", body.Phone)
	addOptional("billing_address", body.BillingAddress)
	addOptional("billing_identifier", body.BillingIdentifier)
	addOptional("billing_social", body.BillingSocial)
	addOptional("signature_url", body.SignatureURL)
	addOptional("payment_method", body.PaymentMethod)
	addOptional("wallet_asset", body.WalletAsset)
	addOptional("wallet_network", body.WalletNetwork)
	addOptional("wallet_address", body.WalletAddress)

	if len(updates) == 0 {
		c.Status(http.StatusNoContent)
		return
	}

	if err := h.DB.Model(&models.User{}).Where("id = ?", userID).Updates(updates).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error saving billing profile")
		return
	}

	var refreshed models.User
	if err := h.DB.Where("id = ?", userID).First(&refreshed).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error reloading user")
		return
	}
	c.JSON(http.StatusOK, userBillingFromModel(&refreshed))
}

type teamBillingProfileResponse struct {
	Name           string  `json:"name"`
	BillingAddress *string `json:"billingAddress,omitempty"`
	LicenseNumber  *string `json:"licenseNumber,omitempty"`
}

// GetTeamBillingProfile returns the team's BILL TO block fields.
func (h *Handler) GetTeamBillingProfile(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}
	var team models.Team
	if err := h.DB.Where("id = ?", teamID).First(&team).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error loading team")
		return
	}
	c.JSON(http.StatusOK, teamBillingProfileResponse{
		Name:           team.Name,
		BillingAddress: team.BillingAddress,
		LicenseNumber:  team.LicenseNumber,
	})
}

// PatchTeamBillingProfile updates the team's BILL TO block.
func (h *Handler) PatchTeamBillingProfile(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}

	var body struct {
		BillingAddress *string `json:"billingAddress"`
		LicenseNumber  *string `json:"licenseNumber"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid JSON")
		return
	}

	updates := map[string]any{}
	addOptional := func(col string, ptr *string) {
		if ptr == nil {
			return
		}
		trimmed := strings.TrimSpace(*ptr)
		if trimmed == "" {
			updates[col] = gorm.Expr("NULL")
		} else {
			updates[col] = trimmed
		}
	}
	addOptional("billing_address", body.BillingAddress)
	addOptional("license_number", body.LicenseNumber)

	if len(updates) == 0 {
		c.Status(http.StatusNoContent)
		return
	}
	if err := h.DB.Model(&models.Team{}).Where("id = ?", teamID).Updates(updates).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error saving team billing profile")
		return
	}

	var team models.Team
	if err := h.DB.Where("id = ?", teamID).First(&team).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error reloading team")
		return
	}
	c.JSON(http.StatusOK, teamBillingProfileResponse{
		Name:           team.Name,
		BillingAddress: team.BillingAddress,
		LicenseNumber:  team.LicenseNumber,
	})
}
