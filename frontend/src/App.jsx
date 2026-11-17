import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext.jsx'
import { useAuth } from './context/useAuth.js'
import AppLayout from './layouts/AppLayout.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import LoginPage from './pages/LoginPage.jsx'
import ModulePlaceholder from './pages/ModulePlaceholder.jsx'
import CustomerListPage from './pages/CustomerListPage.jsx'
import CustomerDetailsPage from './pages/CustomerDetailsPage.jsx'
import CustomerFormPage from './pages/CustomerFormPage.jsx'

const modules = [
  { path: 'bills', title: 'Bills' },
  { path: 'bill-items', title: 'Bill items' },
  { path: 'accounting', title: 'Accounting' },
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

function CustomerDetailsRoute() {
  const { id } = useParams()
  return <CustomerDetailsPage key={id} />
}

function CustomerFormRoute({ mode }) {
  const { id } = useParams()
  return <CustomerFormPage key={`${mode}-${id ?? 'new'}`} mode={mode} />
}

function ApplicationRoutes() {
  const { isAuthenticated } = useAuth()

  return (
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
        <Route path="customers" element={<CustomerListPage />} />
        <Route path="customers/new" element={<CustomerFormRoute mode="create" />} />
        <Route path="customers/:id" element={<CustomerDetailsRoute />} />
        <Route path="customers/:id/edit" element={<CustomerFormRoute mode="edit" />} />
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
