package auth

import (
	"errors"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	"billing-app/models"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

const tokenLifetime = 72 * time.Hour

var ErrInvalidCredentials = errors.New("invalid email or password")
var (
	ErrInvalidFullName        = errors.New("full name is required and must not exceed 150 characters")
	ErrInvalidProfileEmail    = errors.New("a valid email address is required")
	ErrProfileEmailInUse      = errors.New("email address is already in use")
	ErrInvalidCurrentPassword = errors.New("current password is incorrect")
	ErrInvalidNewPassword     = errors.New("new password is required and must not exceed 72 bytes")
)

type Service struct {
	db        *gorm.DB
	jwtSecret []byte
}

type Claims struct {
	UserID uint64 `json:"user_id"`
	jwt.RegisteredClaims
}

type LoginResult struct {
	AccessToken string
	ExpiresAt   time.Time
	User        models.User
}

func NewService(db *gorm.DB, jwtSecret []byte) *Service {
	return &Service{db: db, jwtSecret: jwtSecret}
}

func (s *Service) Login(email, password string) (LoginResult, error) {
	var user models.User
	err := s.db.Preload("Role").
		Where("email = ?", strings.ToLower(strings.TrimSpace(email))).
		First(&user).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return LoginResult{}, ErrInvalidCredentials
	}
	if err != nil {
		return LoginResult{}, err
	}

	if bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(password)) != nil || !user.IsActive {
		return LoginResult{}, ErrInvalidCredentials
	}

	now := time.Now()
	expiresAt := now.Add(tokenLifetime)
	claims := Claims{
		UserID: user.ID,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    "billing-app",
			Subject:   "user",
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(expiresAt),
		},
	}

	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signedToken, err := token.SignedString(s.jwtSecret)
	if err != nil {
		return LoginResult{}, err
	}

	return LoginResult{
		AccessToken: signedToken,
		ExpiresAt:   expiresAt,
		User:        user,
	}, nil
}

func (s *Service) UpdateProfile(userID uint64, fullName, email string) (models.User, error) {
	fullName = strings.TrimSpace(fullName)
	if fullName == "" || utf8.RuneCountInString(fullName) > 150 {
		return models.User{}, ErrInvalidFullName
	}

	email = strings.ToLower(strings.TrimSpace(email))
	address, err := mail.ParseAddress(email)
	if err != nil || address.Address != email || utf8.RuneCountInString(email) > 191 {
		return models.User{}, ErrInvalidProfileEmail
	}

	var emailCount int64
	if err := s.db.Model(&models.User{}).
		Where("LOWER(email) = ? AND id <> ?", email, userID).
		Count(&emailCount).Error; err != nil {
		return models.User{}, err
	}
	if emailCount > 0 {
		return models.User{}, ErrProfileEmailInUse
	}

	if err := s.db.Model(&models.User{}).
		Where("id = ?", userID).
		Updates(map[string]interface{}{
			"full_name": fullName,
			"email":     email,
		}).Error; err != nil {
		if errors.Is(err, gorm.ErrDuplicatedKey) {
			return models.User{}, ErrProfileEmailInUse
		}
		return models.User{}, err
	}

	var user models.User
	if err := s.db.Preload("Role").First(&user, userID).Error; err != nil {
		return models.User{}, err
	}
	return user, nil
}

func (s *Service) ChangePassword(userID uint64, currentPassword, newPassword string) error {
	if newPassword == "" || len([]byte(newPassword)) > 72 {
		return ErrInvalidNewPassword
	}

	var user models.User
	if err := s.db.First(&user, userID).Error; err != nil {
		return err
	}
	if bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(currentPassword)) != nil {
		return ErrInvalidCurrentPassword
	}

	passwordHash, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	result := s.db.Model(&models.User{}).
		Where("id = ?", userID).
		Update("password_hash", string(passwordHash))
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return nil
}
