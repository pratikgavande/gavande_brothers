CREATE TABLE accounting_accounts (
    accountId BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    accountCode VARCHAR(32) NOT NULL,
    accountName VARCHAR(120) NOT NULL,
    accountType ENUM('asset', 'liability', 'equity', 'income', 'expense') NOT NULL,
    accountSubtype VARCHAR(32) NOT NULL DEFAULT 'other',
    parentAccountId BIGINT UNSIGNED NULL,
    description VARCHAR(500) NOT NULL DEFAULT '',
    isSystem BOOLEAN NOT NULL DEFAULT FALSE,
    isActive BOOLEAN NOT NULL DEFAULT TRUE,
    createdBy BIGINT UNSIGNED NULL,
    updatedBy BIGINT UNSIGNED NULL,
    createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (accountId),
    UNIQUE KEY uq_accounting_accounts_code (accountCode),
    KEY idx_accounting_accounts_type_active (accountType, isActive),
    KEY idx_accounting_accounts_parent (parentAccountId),
    CONSTRAINT fk_accounting_accounts_parent
        FOREIGN KEY (parentAccountId) REFERENCES accounting_accounts (accountId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_accounting_accounts_creator
        FOREIGN KEY (createdBy) REFERENCES users (id)
        ON UPDATE RESTRICT ON DELETE SET NULL,
    CONSTRAINT fk_accounting_accounts_updater
        FOREIGN KEY (updatedBy) REFERENCES users (id)
        ON UPDATE RESTRICT ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE accounting_vouchers (
    voucherId BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    voucherType ENUM('expense', 'income', 'receipt', 'payment', 'contra', 'journal', 'opening', 'adjustment') NOT NULL,
    voucherNumber VARCHAR(40) NOT NULL,
    financialYearStart DATE NOT NULL,
    voucherDate DATE NOT NULL,
    description TEXT NOT NULL,
    remarks TEXT NOT NULL,
    status ENUM('draft', 'posted', 'reversed') NOT NULL DEFAULT 'draft',
    sourceBillId INT NULL,
    sourceCustomerPaymentId BIGINT UNSIGNED NULL,
    sourceRevision INT UNSIGNED NOT NULL DEFAULT 1,
    sourceHash CHAR(64) NULL,
    requestKey VARCHAR(64) NULL,
    requestHash CHAR(64) NULL,
    reversesVoucherId BIGINT UNSIGNED NULL,
    createdBy BIGINT UNSIGNED NULL,
    updatedBy BIGINT UNSIGNED NULL,
    postedBy BIGINT UNSIGNED NULL,
    postedAt DATETIME(3) NULL,
    createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (voucherId),
    UNIQUE KEY uq_accounting_vouchers_number (voucherType, financialYearStart, voucherNumber),
    UNIQUE KEY uq_accounting_vouchers_bill_revision (sourceBillId, sourceRevision),
    UNIQUE KEY uq_accounting_vouchers_payment_revision (sourceCustomerPaymentId, sourceRevision),
    UNIQUE KEY uq_accounting_vouchers_request_key (requestKey),
    UNIQUE KEY uq_accounting_vouchers_reversal (reversesVoucherId),
    KEY idx_accounting_vouchers_date_status (voucherDate, status, voucherType),
    KEY idx_accounting_vouchers_source_hash (sourceHash),
    CONSTRAINT chk_accounting_vouchers_source CHECK (
        sourceBillId IS NULL OR sourceCustomerPaymentId IS NULL
    ),
    CONSTRAINT chk_accounting_vouchers_source_revision CHECK (sourceRevision > 0),
    CONSTRAINT chk_accounting_vouchers_financial_year CHECK (
        MONTH(financialYearStart) = 4 AND DAYOFMONTH(financialYearStart) = 1
    ),
    CONSTRAINT fk_accounting_vouchers_bill
        FOREIGN KEY (sourceBillId) REFERENCES bills (billId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_accounting_vouchers_customer_payment
        FOREIGN KEY (sourceCustomerPaymentId) REFERENCES customer_payments (paymentId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_accounting_vouchers_reversal
        FOREIGN KEY (reversesVoucherId) REFERENCES accounting_vouchers (voucherId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_accounting_vouchers_creator
        FOREIGN KEY (createdBy) REFERENCES users (id)
        ON UPDATE RESTRICT ON DELETE SET NULL,
    CONSTRAINT fk_accounting_vouchers_updater
        FOREIGN KEY (updatedBy) REFERENCES users (id)
        ON UPDATE RESTRICT ON DELETE SET NULL,
    CONSTRAINT fk_accounting_vouchers_poster
        FOREIGN KEY (postedBy) REFERENCES users (id)
        ON UPDATE RESTRICT ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE accounting_voucher_lines (
    lineId BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    voucherId BIGINT UNSIGNED NOT NULL,
    lineNumber INT UNSIGNED NOT NULL,
    accountId BIGINT UNSIGNED NOT NULL,
    description VARCHAR(500) NOT NULL DEFAULT '',
    debit DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    credit DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    PRIMARY KEY (lineId),
    UNIQUE KEY uq_accounting_voucher_lines_number (voucherId, lineNumber),
    KEY idx_accounting_voucher_lines_account (accountId, voucherId),
    CONSTRAINT chk_accounting_voucher_lines_sides CHECK (
        (debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)
    ),
    CONSTRAINT fk_accounting_voucher_lines_voucher
        FOREIGN KEY (voucherId) REFERENCES accounting_vouchers (voucherId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_accounting_voucher_lines_account
        FOREIGN KEY (accountId) REFERENCES accounting_accounts (accountId)
        ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE accounting_voucher_sequences (
    voucherType VARCHAR(16) NOT NULL,
    financialYearStart DATE NOT NULL,
    lastNumber BIGINT UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (voucherType, financialYearStart),
    CONSTRAINT chk_accounting_voucher_sequences_financial_year CHECK (
        MONTH(financialYearStart) = 4 AND DAYOFMONTH(financialYearStart) = 1
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE accounting_expense_details (
    voucherId BIGINT UNSIGNED NOT NULL,
    expenseAccountId BIGINT UNSIGNED NOT NULL,
    settlementAccountId BIGINT UNSIGNED NOT NULL,
    paymentMode ENUM('Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other') NOT NULL,
    vendorName VARCHAR(250) NULL,
    invoiceNumber VARCHAR(100) NULL,
    baseAmount DECIMAL(15,2) NOT NULL,
    gstAmount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    remarks TEXT NOT NULL,
    PRIMARY KEY (voucherId),
    KEY idx_accounting_expense_details_account (expenseAccountId),
    KEY idx_accounting_expense_details_settlement (settlementAccountId),
    CONSTRAINT chk_accounting_expense_details_amounts CHECK (
        baseAmount > 0 AND gstAmount >= 0
    ),
    CONSTRAINT fk_accounting_expense_details_voucher
        FOREIGN KEY (voucherId) REFERENCES accounting_vouchers (voucherId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_accounting_expense_details_expense_account
        FOREIGN KEY (expenseAccountId) REFERENCES accounting_accounts (accountId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_accounting_expense_details_settlement_account
        FOREIGN KEY (settlementAccountId) REFERENCES accounting_accounts (accountId)
        ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE accounting_income_details (
    voucherId BIGINT UNSIGNED NOT NULL,
    incomeAccountId BIGINT UNSIGNED NOT NULL,
    receivingAccountId BIGINT UNSIGNED NOT NULL,
    receivedThrough ENUM('Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other') NOT NULL,
    receivedFrom VARCHAR(250) NULL,
    referenceNumber VARCHAR(100) NULL,
    baseAmount DECIMAL(15,2) NOT NULL,
    gstAmount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    remarks TEXT NOT NULL,
    PRIMARY KEY (voucherId),
    KEY idx_accounting_income_details_account (incomeAccountId),
    KEY idx_accounting_income_details_receiving (receivingAccountId),
    KEY idx_accounting_income_details_reference (referenceNumber),
    CONSTRAINT chk_accounting_income_details_amounts CHECK (
        baseAmount > 0 AND gstAmount >= 0
    ),
    CONSTRAINT fk_accounting_income_details_voucher
        FOREIGN KEY (voucherId) REFERENCES accounting_vouchers (voucherId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_accounting_income_details_income_account
        FOREIGN KEY (incomeAccountId) REFERENCES accounting_accounts (accountId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_accounting_income_details_receiving_account
        FOREIGN KEY (receivingAccountId) REFERENCES accounting_accounts (accountId)
        ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE accounting_transfer_details (
    voucherId BIGINT UNSIGNED NOT NULL,
    fromAccountId BIGINT UNSIGNED NOT NULL,
    toAccountId BIGINT UNSIGNED NOT NULL,
    amount DECIMAL(15,2) NOT NULL,
    remarks TEXT NOT NULL,
    PRIMARY KEY (voucherId),
    KEY idx_accounting_transfer_details_from (fromAccountId),
    KEY idx_accounting_transfer_details_to (toAccountId),
    CONSTRAINT chk_accounting_transfer_details_amount CHECK (amount > 0),
    CONSTRAINT chk_accounting_transfer_details_accounts CHECK (fromAccountId <> toAccountId),
    CONSTRAINT fk_accounting_transfer_details_voucher
        FOREIGN KEY (voucherId) REFERENCES accounting_vouchers (voucherId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_accounting_transfer_details_from
        FOREIGN KEY (fromAccountId) REFERENCES accounting_accounts (accountId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_accounting_transfer_details_to
        FOREIGN KEY (toAccountId) REFERENCES accounting_accounts (accountId)
        ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE accounting_payment_method_accounts (
    paymentMethod VARCHAR(32) NOT NULL,
    accountId BIGINT UNSIGNED NOT NULL,
    updatedBy BIGINT UNSIGNED NULL,
    updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (paymentMethod),
    KEY idx_accounting_payment_method_accounts_account (accountId),
    CONSTRAINT chk_accounting_payment_method_accounts_method CHECK (
        paymentMethod IN ('Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other')
    ),
    CONSTRAINT fk_accounting_payment_method_accounts_account
        FOREIGN KEY (accountId) REFERENCES accounting_accounts (accountId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_accounting_payment_method_accounts_updater
        FOREIGN KEY (updatedBy) REFERENCES users (id)
        ON UPDATE RESTRICT ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE accounting_audit_log (
    auditId BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    voucherId BIGINT UNSIGNED NULL,
    accountId BIGINT UNSIGNED NULL,
    action VARCHAR(32) NOT NULL,
    actorId BIGINT UNSIGNED NULL,
    oldValues JSON NULL,
    newValues JSON NULL,
    createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (auditId),
    KEY idx_accounting_audit_voucher (voucherId, createdAt),
    KEY idx_accounting_audit_account (accountId, createdAt),
    KEY idx_accounting_audit_actor (actorId, createdAt),
    CONSTRAINT chk_accounting_audit_entity CHECK (
        (voucherId IS NOT NULL AND accountId IS NULL) OR
        (voucherId IS NULL AND accountId IS NOT NULL)
    ),
    CONSTRAINT fk_accounting_audit_voucher
        FOREIGN KEY (voucherId) REFERENCES accounting_vouchers (voucherId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_accounting_audit_account
        FOREIGN KEY (accountId) REFERENCES accounting_accounts (accountId)
        ON UPDATE RESTRICT ON DELETE SET NULL,
    CONSTRAINT fk_accounting_audit_actor
        FOREIGN KEY (actorId) REFERENCES users (id)
        ON UPDATE RESTRICT ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT IGNORE INTO accounting_accounts
    (accountCode, accountName, accountType, accountSubtype, description, isSystem)
VALUES
    ('ASSET-CASH', 'Cash in Hand', 'asset', 'cash', '', TRUE),
    ('ASSET-BANK', 'Bank Account', 'asset', 'bank', 'Rename to the actual bank account name.', TRUE),
    ('ASSET-AR', 'Accounts Receivable', 'asset', 'receivable', '', TRUE),
    ('ASSET-TDS-REC', 'TDS Receivable', 'asset', 'tds_receivable', '', TRUE),
    ('ASSET-GST-IN', 'GST Input Tax Credit', 'asset', 'gst_input', '', TRUE),
    ('ASSET-OTHER', 'Other Assets', 'asset', 'other', '', TRUE),
    ('LIAB-AP', 'Accounts Payable', 'liability', 'payable', '', TRUE),
    ('LIAB-GST', 'GST Payable', 'liability', 'gst_payable', '', TRUE),
    ('LIAB-TDS', 'TDS Payable', 'liability', 'tds_payable', '', TRUE),
    ('LIAB-LOAN', 'Loans', 'liability', 'loan', '', TRUE),
    ('LIAB-OTHER', 'Other Liabilities', 'liability', 'other', '', TRUE),
    ('INC-SURVEY', 'Surveying Service Income', 'income', 'service_income', '', TRUE),
    ('INC-OTHER', 'Other Business Income', 'income', 'other_income', '', TRUE),
    ('EXP-SALARY', 'Salary Expenses', 'expense', 'salary', '', TRUE),
    ('EXP-RENT', 'Office Rent', 'expense', 'rent', '', TRUE),
    ('EXP-ELECTRICITY', 'Electricity Expenses', 'expense', 'utilities', '', TRUE),
    ('EXP-TRAVEL', 'Travel Expenses', 'expense', 'travel', '', TRUE),
    ('EXP-VEHICLE', 'Vehicle Expenses', 'expense', 'vehicle', '', TRUE),
    ('EXP-EQUIPMENT', 'Equipment Expenses', 'expense', 'equipment', '', TRUE),
    ('EXP-TELECOM', 'Telephone and Internet', 'expense', 'telecom', '', TRUE),
    ('EXP-STATIONERY', 'Stationery', 'expense', 'stationery', '', TRUE),
    ('EXP-REPAIRS', 'Repairs and Maintenance', 'expense', 'repairs', '', TRUE),
    ('EXP-PROFESSIONAL', 'Professional Fees', 'expense', 'professional_fees', '', TRUE),
    ('EXP-OTHER', 'Other Expenses', 'expense', 'other', '', TRUE),
    ('EQ-CAPITAL', 'Capital', 'equity', 'capital', '', TRUE),
    ('EQ-DRAWINGS', 'Drawings', 'equity', 'drawings', '', TRUE),
    ('EQ-RETAINED', 'Retained Earnings', 'equity', 'retained_earnings', '', TRUE),
    ('EQ-OPENING', 'Opening Balance Adjustments', 'equity', 'opening_adjustment', '', TRUE);

INSERT IGNORE INTO accounting_payment_method_accounts (paymentMethod, accountId)
SELECT 'Cash', accountId FROM accounting_accounts WHERE accountCode = 'ASSET-CASH';

INSERT IGNORE INTO accounting_payment_method_accounts (paymentMethod, accountId)
SELECT methods.paymentMethod, accounts.accountId
FROM (
    SELECT 'UPI' AS paymentMethod
    UNION ALL SELECT 'Bank Transfer'
    UNION ALL SELECT 'Cheque'
    UNION ALL SELECT 'Other'
) AS methods
CROSS JOIN accounting_accounts AS accounts
WHERE accounts.accountCode = 'ASSET-BANK';
