import { Route, Routes } from 'react-router-dom';
import AppShell from './AppShell';
import RequireAuth from './components/RequireAuth';
import { AuthProvider } from './contexts/AuthContext';
import AuthPage from './pages/AuthPage';
import BrowserSourcePage from './pages/BrowserSourcePage';
import AlertsOverlayPage from './pages/AlertsOverlayPage';
import CueOverlayPage from './pages/CueOverlayPage';
import CueSoundPage from './pages/CueSoundPage';
import DashboardPage from './pages/DashboardPage';
import ClipFormPage from './pages/ClipFormPage';
import LayoutAreasPage from './pages/LayoutAreasPage';
import LanHelpPage from './pages/LanHelpPage';
import ChecklistsListPage from './pages/ChecklistsListPage';
import ChecklistEditorPage from './pages/ChecklistEditorPage';
import GifsPage from './pages/GifsPage';
import BrowseCategoriesPage from './pages/BrowseCategoriesPage';
import BrowseCategoryClipsPage from './pages/BrowseCategoryClipsPage';
import TwitchPresetsPage from './pages/TwitchPresetsPage';
import AlertTriggersPage from './pages/AlertTriggersPage';
import StreamerBotEventsPage from './pages/StreamerBotEventsPage';
import MacrosPage from './pages/MacrosPage';
import ControlDashboardsListPage from './pages/ControlDashboardsListPage';
import ControlPanelPage from './pages/ControlPanelPage';
import ContentPanelsPage from './pages/ContentPanelsPage';
import ContentEditorPage from './pages/ContentEditorPage';
import ContentPanelOverlayPage from './pages/ContentPanelOverlayPage';
import ChatCommandsPage from './pages/ChatCommandsPage';

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/overlay/browser" element={<BrowserSourcePage />} />
        <Route path="/overlay/alerts" element={<AlertsOverlayPage />} />
        <Route path="/overlay/cue" element={<CueOverlayPage />} />
        <Route path="/overlay/panel/:key" element={<ContentPanelOverlayPage />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/setup" element={<AuthPage mode="setup" />} />
        <Route
          element={
            <RequireAuth>
              <AppShell />
            </RequireAuth>
          }
        >
          <Route path="/" element={<DashboardPage />} />
          <Route path="/browse" element={<BrowseCategoriesPage />} />
          <Route path="/browse/favorites" element={<BrowseCategoryClipsPage />} />
          <Route path="/browse/categories/:categoryId" element={<BrowseCategoryClipsPage />} />
          <Route path="/content" element={<ContentPanelsPage />} />
          <Route path="/content/:id" element={<ContentEditorPage />} />
          <Route path="/checklists" element={<ChecklistsListPage />} />
          <Route path="/gifs" element={<GifsPage />} />
          <Route path="/macros" element={<MacrosPage />} />
          <Route path="/chat-commands" element={<ChatCommandsPage />} />
          <Route path="/panel" element={<ControlDashboardsListPage />} />
          <Route path="/panel/:id" element={<ControlPanelPage />} />
          <Route path="/checklists/:id" element={<ChecklistEditorPage mode="edit" />} />
          <Route path="/clips/new" element={<ClipFormPage mode="create" />} />
          <Route path="/clips/:id/edit" element={<ClipFormPage mode="edit" />} />
          <Route path="/settings/layout-areas" element={<LayoutAreasPage />} />
          <Route path="/settings/twitch-presets" element={<TwitchPresetsPage />} />
          <Route path="/settings/alert-triggers" element={<AlertTriggersPage />} />
          <Route path="/settings/cue-sound" element={<CueSoundPage />} />
          <Route path="/settings/lan" element={<LanHelpPage />} />
          <Route path="/settings/streamerbot-events" element={<StreamerBotEventsPage />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
