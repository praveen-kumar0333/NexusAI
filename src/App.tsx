import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { RegisterPage } from './pages/RegisterPage.tsx';
import { DashboardLayout } from './layouts/DashboardLayout.tsx';
import { DashboardOverview } from './pages/DashboardOverview.tsx';
import { AIAssistantPage } from './pages/AIAssistantPage.tsx';
import { KnowledgeBasePage } from './pages/KnowledgeBasePage.tsx';
import { AIAgentsPage } from './pages/AIAgentsPage.tsx';
import { WorkflowsPage } from './pages/WorkflowsPage.tsx';
import { ApprovalsPage } from './pages/ApprovalsPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          {/* Public Marketing & Authentication */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />

          {/* Protected Enterprise SaaS Workspace */}
          <Route path="/app" element={<DashboardLayout />}>
            <Route index element={<Navigate to="/app/overview" replace />} />
            <Route path="overview" element={<DashboardOverview />} />
            <Route path="assistant" element={<AIAssistantPage />} />
            <Route path="knowledge" element={<KnowledgeBasePage />} />
            <Route path="agents" element={<AIAgentsPage />} />
            <Route path="workflows" element={<WorkflowsPage />} />
            <Route path="approvals" element={<ApprovalsPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>

          {/* Catch-all Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
