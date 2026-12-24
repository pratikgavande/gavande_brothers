package auth

import (
	"errors"
	"log"
	"net/http"
	"time"

	"billing-app/middleware"
	"billing-app/models"
	authservice "billing-app/services/auth"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type Controller struct {
	service *authservice.Service
}

func NewController(service *authservice.Service) *Controller {
	return &Controller{service: service}
}

func (c *Controller) Login(ctx *gin.Context) {
	var request struct {
		Email    string `json:"email" binding:"required,email"`
		Password string `json:"password" binding:"required"`
	}
	if err := ctx.ShouldBindJSON(&request); err != nil {
		ctx.JSON(http.StatusBadRequest, gin.H{"error": "valid email and password are required"})
		return
	}

	result, err := c.service.Login(request.Email, request.Password)
	if errors.Is(err, authservice.ErrInvalidCredentials) {
		ctx.JSON(http.StatusUnauthorized, gin.H{"error": "invalid email or password"})
		return
	}
	if err != nil {
		log.Printf("login failed: %v", err)
		ctx.JSON(http.StatusInternalServerError, gin.H{"error": "could not complete login"})
		return
	}

	ctx.JSON(http.StatusOK, gin.H{
		"access_token": result.AccessToken,
		"token_type":   "Bearer",
		"expires_at":   result.ExpiresAt,
		"user":         result.User,
	})
}

func (c *Controller) Me(ctx *gin.Context) {
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		ctx.JSON(http.StatusUnauthorized, gin.H{"error": "authentication required"})
		return
	}
	ctx.JSON(http.StatusOK, gin.H{"user": profileResponse(user)})
}

func (c *Controller) UpdateMe(ctx *gin.Context) {
	currentUser, ok := middleware.CurrentUser(ctx)
	if !ok {
		ctx.JSON(http.StatusUnauthorized, gin.H{"error": "authentication required"})
		return
	}

	var request struct {
		FullName string `json:"full_name" binding:"required"`
		Email    string `json:"email" binding:"required,email"`
	}
	if err := ctx.ShouldBindJSON(&request); err != nil {
		ctx.JSON(http.StatusBadRequest, gin.H{"error": "full name and a valid email address are required"})
		return
	}

	user, err := c.service.UpdateProfile(currentUser.ID, request.FullName, request.Email)
	switch {
	case errors.Is(err, authservice.ErrInvalidFullName), errors.Is(err, authservice.ErrInvalidProfileEmail):
		ctx.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	case errors.Is(err, authservice.ErrProfileEmailInUse):
		ctx.JSON(http.StatusConflict, gin.H{"error": err.Error()})
		return
	case err != nil:
		log.Printf("update profile failed: %v", err)
		ctx.JSON(http.StatusInternalServerError, gin.H{"error": "could not update profile"})
		return
	}

	ctx.JSON(http.StatusOK, gin.H{"user": profileResponse(user)})
}

func (c *Controller) ChangePassword(ctx *gin.Context) {
	currentUser, ok := middleware.CurrentUser(ctx)
	if !ok {
		ctx.JSON(http.StatusUnauthorized, gin.H{"error": "authentication required"})
		return
	}

	var request struct {
		CurrentPassword string `json:"current_password" binding:"required"`
		NewPassword     string `json:"new_password" binding:"required"`
	}
	if err := ctx.ShouldBindJSON(&request); err != nil {
		ctx.JSON(http.StatusBadRequest, gin.H{"error": "current password and new password are required"})
		return
	}

	err := c.service.ChangePassword(currentUser.ID, request.CurrentPassword, request.NewPassword)
	switch {
	case errors.Is(err, authservice.ErrInvalidCurrentPassword):
		ctx.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	case errors.Is(err, authservice.ErrInvalidNewPassword):
		ctx.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	case errors.Is(err, gorm.ErrRecordNotFound):
		ctx.JSON(http.StatusNotFound, gin.H{"error": "user account not found"})
		return
	case err != nil:
		log.Printf("change password failed: %v", err)
		ctx.JSON(http.StatusInternalServerError, gin.H{"error": "could not update password"})
		return
	}

	ctx.JSON(http.StatusOK, gin.H{"message": "password updated successfully"})
}

type profileRole struct {
	Name string `json:"name"`
	Code string `json:"code"`
}

type profileData struct {
	ID        uint64      `json:"id"`
	FullName  string      `json:"full_name"`
	Email     string      `json:"email"`
	Role      profileRole `json:"role"`
	IsActive  bool        `json:"is_active"`
	CreatedAt time.Time   `json:"created_at"`
}

func profileResponse(user models.User) profileData {
	return profileData{
		ID:       user.ID,
		FullName: user.FullName,
		Email:    user.Email,
		Role: profileRole{
			Name: user.Role.Name,
			Code: user.Role.Code,
		},
		IsActive:  user.IsActive,
		CreatedAt: user.CreatedAt,
	}
}
