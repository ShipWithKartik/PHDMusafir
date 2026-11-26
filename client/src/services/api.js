import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'https://phdmusafir-1.onrender.com/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Automatically attach JWT token to every request if available
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('phdmusafir_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// A 401 on a request that carried our token means the token expired or was
// revoked: drop the session so the UI stops showing a logged-in state.
api.interceptors.response.use(
  (res) => res,
  (error) => {
    const sentToken = !!error?.config?.headers?.Authorization;
    if (error?.response?.status === 401 && sentToken && !String(error.config?.url || '').includes('/auth/login')) {
      localStorage.removeItem('phdmusafir_token');
      localStorage.removeItem('phdmusafir_user');
      window.dispatchEvent(new Event('phdmusafir:session-expired'));
    }
    return Promise.reject(error);
  }
);

export default api;
