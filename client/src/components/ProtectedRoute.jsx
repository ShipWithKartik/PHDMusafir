import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

/**
 * Wrap any <Route element={...}> with this to require auth.
 * - Not logged in → /login
 * - adminOnly and the (server-verified) user is not an admin → /
 */
export default function ProtectedRoute({ children, adminOnly = false }) {
  const { user, isLoggedIn, loading } = useAuth();
  const location = useLocation();

  // Still verifying the stored session with the server
  if (loading) return null;

  if (!isLoggedIn) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (adminOnly && user?.role !== 'admin') {
    return <Navigate to="/" replace />;
  }

  return children;
}
