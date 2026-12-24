CREATE TABLE bill_payments (
    paymentId BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    billId INT NOT NULL,
    amount INT NOT NULL,
    paymentDate DATE NOT NULL,
    paymentMethod VARCHAR(32) NOT NULL,
    remarks TEXT NOT NULL DEFAULT (''),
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
