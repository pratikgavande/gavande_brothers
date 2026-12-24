ALTER TABLE `bill_items`
    MODIFY COLUMN `rate` TEXT NULL,
    MODIFY COLUMN `unit` TEXT NULL;

UPDATE `bill_items`
SET
    `rate` = CASE
        WHEN TRIM(`rate`) REGEXP '^[0-9]{1,10}$'
            AND CAST(TRIM(`rate`) AS DECIMAL(10, 0)) <= 2147483647
        THEN TRIM(`rate`)
        ELSE NULL
    END,
    `unit` = CASE
        WHEN TRIM(`unit`) REGEXP '^[0-9]{1,9}([.][0-9]{1,3})?$'
            AND CAST(TRIM(`unit`) AS DECIMAL(12, 3)) > 0
            AND CAST(TRIM(`unit`) AS DECIMAL(12, 3)) <= 999999999.999
        THEN TRIM(`unit`)
        ELSE NULL
    END;

ALTER TABLE `bill_items`
    MODIFY COLUMN `rate` INT NULL,
    MODIFY COLUMN `unit` DECIMAL(12, 3) NULL;
