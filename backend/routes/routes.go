package routes

import (
	"billing-app/config"
	"billing-app/controllers"
	accountingcontroller "billing-app/controllers/accounting"
	authcontroller "billing-app/controllers/auth"
	itemcontroller "billing-app/controllers/bill_items"
	billcontroller "billing-app/controllers/bills"
	customercontroller "billing-app/controllers/customers"
	rolecontroller "billing-app/controllers/roles"
	"billing-app/middleware"
	"billing-app/services/auth"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func Register(router *gin.Engine, db *gorm.DB, authService *auth.Service, jwtSecret []byte, smtpConfig config.SMTPConfig, invoiceConfig config.InvoiceConfig) {
	healthController := controllers.NewHealthController(db)
	router.GET("/api/v1/health", healthController.Check)

	authController := authcontroller.NewController(authService)
	roleController := rolecontroller.NewController(db)
	customerController := customercontroller.NewController(db)
	billController := billcontroller.NewController(db, smtpConfig, invoiceConfig)
	billItemController := itemcontroller.NewController(db)
	accountingController := accountingcontroller.NewController(db)

	api := router.Group("/api/v1")
	api.POST("/auth/login", authController.Login)

	protected := api.Group("")
	protected.Use(middleware.Authenticate(db, jwtSecret))
	protected.GET("/auth/me", authController.Me)
	protected.PATCH("/auth/me", authController.UpdateMe)
	protected.POST("/auth/me/password", authController.ChangePassword)
	protected.GET("/customers", customerController.List)
	protected.GET("/customers/:id", customerController.Get)
	protected.POST("/customers", customerController.Create)
	protected.PATCH("/customers/:id", customerController.Update)
	protected.GET("/customers/:id/financial-summary", customerController.FinancialSummary)
	protected.GET("/customers/:id/payments", customerController.ListPayments)
	protected.POST("/customers/:id/payments", customerController.RecordPayment)
	protected.PATCH("/customers/:id/payments/:paymentId", customerController.UpdatePayment)
	protected.GET("/customers/:id/ledger", customerController.Ledger)
	protected.GET("/customers/:id/ledger/pdf", customerController.DownloadLedgerPDF)
	protected.GET("/bills", billController.List)
	protected.GET("/bills/:id", billController.Get)
	protected.POST("/bills", billController.Create)
	protected.PATCH("/bills/:id", billController.Update)
	protected.GET("/bills/:id/pdf", billController.DownloadPDF)
	protected.POST("/bills/:id/send", billController.Send)
	protected.GET("/bills/:id/items", billItemController.ListByBill)
	protected.POST("/bills/:id/items", billItemController.CreateMany)
	protected.GET("/bill-items/:id", billItemController.Get)
	protected.PATCH("/bill-items/:id", billItemController.Update)
	superAdmin := protected.Group("")
	superAdmin.Use(middleware.RequireSuperAdmin())
	superAdmin.GET("/accounting", accountingController.List)
	superAdmin.GET("/accounting/summary", accountingController.Summary)
	superAdmin.GET("/accounting/transactions", accountingController.ListTransactions)
	superAdmin.GET("/accounting/:id", accountingController.Get)
	superAdmin.GET("/income", accountingController.ListIncome)
	superAdmin.GET("/expenses", accountingController.ListExpenses)
	superAdmin.POST("/expenses", accountingController.CreateExpense)
	superAdmin.GET("/expenses/:id", accountingController.GetExpense)
	superAdmin.PUT("/expenses/:id", accountingController.UpdateExpense)
	superAdmin.DELETE("/expenses/:id", accountingController.DeleteExpense)
	accountingV2 := superAdmin.Group("/accounting/v2")
	accountingV2.GET("/dashboard", accountingController.DashboardV2)
	accountingV2.GET("/accounts", accountingController.ListAccounts)
	accountingV2.POST("/accounts", accountingController.CreateAccountV2)
	accountingV2.PATCH("/accounts/:account_id", accountingController.UpdateAccountV2)
	accountingV2.DELETE("/accounts/:account_id", accountingController.ArchiveAccountV2)
	accountingV2.GET("/payment-mappings", accountingController.ListPaymentMethodAccountsV2)
	accountingV2.PUT("/payment-mappings/:method", accountingController.UpdatePaymentMethodAccountV2)
	accountingV2.GET("/vouchers", accountingController.ListVouchersV2)
	accountingV2.GET("/vouchers/by-number", accountingController.GetVoucherByNumberV2)
	accountingV2.POST("/vouchers/journal", accountingController.CreateJournalVoucherV2)
	accountingV2.PUT("/vouchers/draft", accountingController.UpdateDraftVoucherV2)
	accountingV2.POST("/vouchers/post", accountingController.PostVoucherV2)
	accountingV2.POST("/vouchers/reverse", accountingController.ReverseVoucherV2)
	accountingV2.POST("/expense-vouchers", accountingController.CreateExpenseVoucherV2)
	accountingV2.POST("/income-vouchers", accountingController.CreateIncomeVoucherV2)
	accountingV2.POST("/transfers", accountingController.CreateTransferVoucherV2)
	accountingV2.GET("/reports/:report_type", accountingController.ReportV2)
	superAdmin.GET("/roles", roleController.List)
	superAdmin.POST("/roles", roleController.Create)
	superAdmin.PATCH("/roles/:id", roleController.Update)
	superAdmin.DELETE("/roles/:id", roleController.Delete)
}
