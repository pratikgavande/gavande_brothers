ALTER TABLE bills
    ADD COLUMN createRequestKey VARCHAR(64) NULL,
    ADD UNIQUE KEY uq_bills_create_request_key (createRequestKey);

CREATE TABLE bill_payments (
    paymentId BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    billId INT NOT NULL,
    amount INT NOT NULL,
    paymentDate DATE NOT NULL,
    remarks TEXT NOT NULL,
    createdBy BIGINT UNSIGNED NULL,
    createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    idempotencyKey VARCHAR(64) NOT NULL,
    PRIMARY KEY (paymentId),
    UNIQUE KEY uq_bill_payments_idempotency_key (idempotencyKey),
    KEY idx_bill_payments_bill_date (billId, paymentDate, paymentId),
    CONSTRAINT chk_bill_payments_amount CHECK (amount > 0),
    CONSTRAINT fk_bill_payments_bill
        FOREIGN KEY (billId) REFERENCES bills (billId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_bill_payments_creator
        FOREIGN KEY (createdBy) REFERENCES users (id)
        ON UPDATE RESTRICT ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE accounting_transactions (
    transactionId BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    transactionType VARCHAR(16) NOT NULL,
    amount BIGINT NOT NULL,
    description TEXT NOT NULL,
    remarks TEXT NOT NULL,
    transactionDate DATE NOT NULL,
    paymentId BIGINT UNSIGNED NULL,
    expenseCategory VARCHAR(32) NULL,
    salaryMonth CHAR(7) NULL,
    createdBy BIGINT UNSIGNED NULL,
    createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (transactionId),
    UNIQUE KEY uq_accounting_transactions_payment (paymentId),
    KEY idx_accounting_transactions_type_date (transactionType, transactionDate, transactionId),
    KEY idx_accounting_transactions_category_date (expenseCategory, transactionDate, transactionId),
    CONSTRAINT chk_accounting_transactions_type
        CHECK (transactionType IN ('income', 'expense')),
    CONSTRAINT chk_accounting_transactions_amount CHECK (amount > 0),
    CONSTRAINT chk_accounting_transactions_category
        CHECK (
            (transactionType = 'income' AND paymentId IS NOT NULL AND expenseCategory IS NULL)
            OR
            (
                transactionType = 'expense'
                AND paymentId IS NULL
                AND expenseCategory IN ('office', 'site', 'employee_salary', 'other')
            )
        ),
    CONSTRAINT chk_accounting_transactions_salary_month
        CHECK (salaryMonth IS NULL OR expenseCategory = 'employee_salary'),
    CONSTRAINT fk_accounting_transactions_payment
        FOREIGN KEY (paymentId) REFERENCES bill_payments (paymentId)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_accounting_transactions_creator
        FOREIGN KEY (createdBy) REFERENCES users (id)
        ON UPDATE RESTRICT ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
