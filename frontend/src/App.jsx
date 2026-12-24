import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext.jsx'
import AccountingDateRangeProvider from './context/AccountingDateRangeContext.jsx'
import { useAuth } from './context/useAuth.js'
import AppLayout from './layouts/AppLayout.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import LoginPage from './pages/LoginPage.jsx'
import ModulePlaceholder from './pages/ModulePlaceholder.jsx'
import CustomerListPage from './pages/CustomerListPage.jsx'
import CustomerDetailsPage from './pages/CustomerDetailsPage.jsx'
import CustomerLedgerPage from './pages/CustomerLedgerPage.jsx'
import CustomerLedgerListPage from './pages/CustomerLedgerListPage.jsx'
import CustomerLedgerPaymentPage from './pages/CustomerLedgerPaymentPage.jsx'
import CustomerLedgerPaymentsPage from './pages/CustomerLedgerPaymentsPage.jsx'
import CustomerFormPage from './pages/CustomerFormPage.jsx'
import BillListPage from './pages/BillListPage.jsx'
import BillDetailsPage from './pages/BillDetailsPage.jsx'
import BillFormPage from './pages/BillFormPage.jsx'
import BillItemsPage from './pages/BillItemsPage.jsx'
import CreateBillItemsPage from './pages/CreateBillItemsPage.jsx'
import BillItemDetailsPage from './pages/BillItemDetailsPage.jsx'
import BillItemEditPage from './pages/BillItemEditPage.jsx'
import BillItemBillsPage from './pages/BillItemBillsPage.jsx'
import AccountingOverviewPage from './pages/AccountingOverviewPage.jsx'
import IncomePage from './pages/IncomePage.jsx'
import ExpensesPage from './pages/ExpensesPage.jsx'
import ExpenseFormPage from './pages/ExpenseFormPage.jsx'
import ExpenseDetailsPage from './pages/ExpenseDetailsPage.jsx'
import ProfilePage from './pages/ProfilePage.jsx'

const modules = [
  { path: 'users-roles', title: 'Users & roles' },
]

function ProtectedRoute({ children }) {
  const { isAuthenticated } = useAuth()
  const location = useLocation()

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  return children
}

function SuperAdminRoute({ children }) {
  const { user } = useAuth()
  return user?.role?.code === 'superadmin' ? children : <Navigate to="/" replace />
}

function CustomerDetailsRoute() {
  const { id } = useParams()
  return <CustomerDetailsPage key={id} />
}

function CustomerLedgerRoute() {
  const { id } = useParams()
  return <CustomerLedgerPage key={id} />
}

function CustomerLedgerPaymentRoute() {
  const { id } = useParams()
  return <CustomerLedgerPaymentPage id={id} key={id ?? 'new'} />
}

function CustomerFormRoute({ mode }) {
  const { id } = useParams()
  return <CustomerFormPage key={`${mode}-${id ?? 'new'}`} mode={mode} />
}

function BillDetailsRoute() {
  const { id } = useParams()
  return <BillDetailsPage key={id} />
}

function BillFormRoute({ mode }) {
  const { id } = useParams()
  return <BillFormPage key={`${mode}-${id ?? 'new'}`} mode={mode} />
}

function BillItemsRoute() {
  const { billId } = useParams()
  return <BillItemsPage key={billId} />
}

function CreateBillItemsRoute() {
  const { billId } = useParams()
  return <CreateBillItemsPage key={billId} />
}

function BillItemDetailsRoute() {
  const { id } = useParams()
  return <BillItemDetailsPage key={id} />
}

function BillItemEditRoute() {
  const { id } = useParams()
  return <BillItemEditPage key={id} />
}

function ApplicationRoutes() {
  const { isAuthenticated } = useAuth()

  return (
    <AccountingDateRangeProvider>
      <Routes>
        <Route
          path="/login"
          element={isAuthenticated ? <Navigate to="/" replace /> : <LoginPage />}
        />
        <Route
          element={
            <ProtectedRoute>
              <AppLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="customers" element={<CustomerListPage />} />
          <Route path="customers/new" element={<CustomerFormRoute mode="create" />} />
          <Route path="customers/:id" element={<CustomerDetailsRoute />} />
          <Route path="customers/:id/edit" element={<CustomerFormRoute mode="edit" />} />
          <Route path="ledger" element={<CustomerLedgerListPage />} />
          <Route path="ledger/payment" element={<CustomerLedgerPaymentRoute />} />
          <Route path="ledger/customers/:id" element={<CustomerLedgerRoute />} />
          <Route path="ledger/customers/:id/payment" element={<CustomerLedgerPaymentRoute />} />
          <Route path="ledger/customers/:id/payments" element={<CustomerLedgerPaymentsPage />} />
          <Route path="bills" element={<BillListPage />} />
          <Route path="bills/new" element={<BillFormRoute mode="create" />} />
          <Route path="bills/:id" element={<BillDetailsRoute />} />
          <Route path="bills/:id/edit" element={<BillFormRoute mode="edit" />} />
          <Route path="bill-items" element={<BillItemBillsPage />} />
          <Route path="bills/:billId/items" element={<BillItemsRoute />} />
          <Route path="bills/:billId/items/new" element={<CreateBillItemsRoute />} />
          <Route path="bill-items/:id" element={<BillItemDetailsRoute />} />
          <Route path="bill-items/:id/edit" element={<BillItemEditRoute />} />
          <Route path="accounting" element={<SuperAdminRoute><AccountingOverviewPage /></SuperAdminRoute>} />
          <Route path="accounting/income" element={<SuperAdminRoute><IncomePage /></SuperAdminRoute>} />
          <Route path="accounting/expenses" element={<SuperAdminRoute><ExpensesPage /></SuperAdminRoute>} />
          <Route path="accounting/expenses/new" element={<SuperAdminRoute><ExpenseFormPage /></SuperAdminRoute>} />
          <Route path="accounting/expenses/:id/edit" element={<SuperAdminRoute><ExpenseFormPage /></SuperAdminRoute>} />
          <Route path="accounting/expenses/:id" element={<SuperAdminRoute><ExpenseDetailsPage /></SuperAdminRoute>} />
          <Route path="accounting/*" element={<SuperAdminRoute><Navigate to="/accounting" replace /></SuperAdminRoute>} />
          {modules.map((module) => (
            <Route
              key={module.path}
              path={module.path}
              element={<ModulePlaceholder title={module.title} />}
            />
          ))}
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AccountingDateRangeProvider>
  )
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ApplicationRoutes />
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
