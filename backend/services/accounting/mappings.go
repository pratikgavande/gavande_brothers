package accounting

import (
	"errors"
	"strings"
	"time"

	"billing-app/models"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type PaymentMethodAccountRecord struct {
	PaymentMethod string `json:"payment_method"`
	AccountID     uint64 `json:"account_id"`
	AccountCode   string `json:"account_code"`
	AccountName   string `json:"account_name"`
}

func (s *Service) ListPaymentMethodAccounts() ([]PaymentMethodAccountRecord, error) {
	var records []PaymentMethodAccountRecord
	err := s.db.Table("accounting_payment_method_accounts AS m").
		Select("m.paymentMethod AS payment_method, a.accountId AS account_id, a.accountCode AS account_code, a.accountName AS account_name").
		Joins("JOIN accounting_accounts AS a ON a.accountId = m.accountId").
		Order("m.paymentMethod ASC").
		Scan(&records).Error
	return records, err
}

func (s *Service) SetPaymentMethodAccount(paymentMethod string, accountID, actorID uint64) error {
	paymentMethod = strings.TrimSpace(paymentMethod)
	if !validPaymentMode(paymentMethod) || accountID == 0 {
		return ErrInvalidAccount
	}
	return s.db.Transaction(func(tx *gorm.DB) error {
		if err := validateConfiguredAccount(tx, accountID, "asset", []string{"cash", "bank"}); err != nil {
			return err
		}
		updatedBy := actorID
		mapping := models.AccountingPaymentMethodAccount{
			PaymentMethod: paymentMethod,
			AccountID:     accountID,
			UpdatedBy:     &updatedBy,
			UpdatedAt:     time.Now(),
		}
		if err := tx.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "paymentMethod"}},
			DoUpdates: clause.AssignmentColumns([]string{"accountId", "updatedBy", "updatedAt"}),
		}).Create(&mapping).Error; err != nil {
			return err
		}
		return addAccountingAudit(tx, nil, &accountID, "payment_mapping_updated", actorID, nil, mapping)
	})
}

func IsAccountNotFound(err error) bool {
	return errors.Is(err, ErrAccountNotFound) || errors.Is(err, gorm.ErrRecordNotFound)
}
