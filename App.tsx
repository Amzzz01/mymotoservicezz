import React, { useState, useRef, useEffect, useMemo } from 'react';
import { MaintenanceRecord } from './types';
import { useFirestoreRecords } from './hooks/useFirestoreRecords';
import { useVehicles } from './hooks/useVehicles';
import { useReminders } from './hooks/useReminders';
import { useMileageTracker } from './hooks/useMileageTracker';
import MaintenanceForm from './components/MaintenanceForm';
import AISuggestion from './components/AISuggestion';
import ReminderManager from './components/ReminderManager';
import AnalyticsDashboard from './components/AnalyticsDashboard';
import MileageTracker from './components/MileageTracker';
import { useAuth } from './hooks/useAuth';
import AuthPage from './components/AuthPage';
import { useApp } from './context/AppContext';
import SettingsButton from './components/SettingsButton';
import Footer from './components/Footer';
import InstallPrompt from './components/InstallPrompt';
import VehicleSelector from './components/VehicleSelector';
import VehicleManagerModal from './components/VehicleManagerModal';
import AnnouncementSystem from './components/AnnouncementSystem';
import Spinner from './components/Spinner';
import LoadingScreen from './components/LoadingScreen';
import BottomNav, { MainTab, QuickAction } from './components/BottomNav';
import Overview from './components/Overview';
import ServiceHistory from './components/ServiceHistory';
import RoadTaxAlert from './components/RoadTaxAlert';
import RenewRoadTaxModal from './components/RenewRoadTaxModal';
import { useRoadTaxNotifications } from './hooks/useRoadTaxNotifications';
import { useNotificationPrefs } from './hooks/useNotificationPrefs';
import { useViewMode } from './hooks/useViewMode';
import NotificationSettings from './components/NotificationSettings';
import { fillTemplate, formatRoadTaxDate, getRoadTaxAlerts } from './utils/roadTax';
import { unregisterPushToken } from './utils/pushTokens';
import { getAuthErrorMessage } from './utils/authErrors';
import EmailVerifyBanner from './components/EmailVerifyBanner';
import { isAdminRole } from './utils/roles';

// Separate download, so normal users never load the admin code
const AdminPanel = React.lazy(() => import('./components/AdminPanel'));

const NOTIFICATION_TABS: MainTab[] = ['overview', 'analytics', 'mileage', 'reminders'];

const MotoIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M18.586 4H5.414A2.914 2.914 0 002.5 6.914v1.072A8.004 8.004 0 004 12.5v4.619a1 1 0 001.32.949l3.41-1.364A1 1 0 009 17.76V16h6v1.76a1 1 0 01-.27.648l-3.41 1.364a1 1 0 00-1.32.95V22h2a1 1 0 001-1v-1.115a8.04 8.04 0 003-3.033V15a1 1 0 00-1-1h-1v-1.5a8.004 8.004 0 001.5-4.514V6.914A2.914 2.914 0 0018.586 4zM8 12c-1.105 0-2-.895-2-2s.895-2 2-2 2 .895 2 2-.895 2-2 2zm8 0c-1.105 0-2-.895-2-2s.895-2 2-2 2 .895 2 2-.895 2-2 2z" />
  </svg>
);

const LogoutIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
  </svg>
);

function App() {
  const { currentUser, logout, loading: authLoading, redirectError, clearRedirectError, role, roleLoaded } = useAuth();
  const { t, language } = useApp();
  const [activeTab, setActiveTab] = useState<MainTab | 'history'>('overview');
  const [editingRecord, setEditingRecord] = useState<MaintenanceRecord | null>(null);
  const [showVehicleManager, setShowVehicleManager] = useState(false);
  const { viewMode, setViewMode } = useViewMode(currentUser?.uid);
  const [showNotificationSettings, setShowNotificationSettings] = useState(false);
  const [pendingTapSendId, setPendingTapSendId] = useState<string | null>(null);

  // FAB quick-action triggers: each is a nonce that increments on every tap, so the
  // target component's effect fires whether it's already mounted or remounting fresh.
  const [openChoiceTrigger, setOpenChoiceTrigger] = useState(0);
  const [openScannerTrigger, setOpenScannerTrigger] = useState(0);
  const [openMileageFormTrigger, setOpenMileageFormTrigger] = useState(0);
  const [openReminderFormTrigger, setOpenReminderFormTrigger] = useState(0);

  // Custom hooks for data management
  const { vehicles, activeVehicle, addVehicle, updateVehicle, deleteVehicle, setActive, loading: vehiclesLoading, error: vehiclesError } = useVehicles(currentUser?.uid);

  // Splash stays up until auth AND the first vehicles fetch are both ready.
  // hasBootedRef latches so later vehiclesLoading flips (add/delete vehicle) never re-show it.
  const appReady = !authLoading && !vehiclesLoading;
  const hasBootedRef = useRef(false);
  const [showSplash, setShowSplash] = useState(true);

  useEffect(() => {
    if (appReady && !hasBootedRef.current) {
      hasBootedRef.current = true;
      const timer = setTimeout(() => setShowSplash(false), 300);
      return () => clearTimeout(timer);
    }
  }, [appReady]);

  const {
    records,
    addRecord,
    updateRecord,
    deleteRecord,
    error: recordsError,
    costSummary
  } = useFirestoreRecords(currentUser?.uid, activeVehicle?.id);

  const {
    reminders,
    addReminder,
    updateReminder,
    deleteReminder,
    dismissReminder,
  } = useReminders(currentUser?.uid, activeVehicle?.id);

  const {
    logsWithDistance: mileageLogs,
    stats: mileageStats,
    loading: mileageLoading,
    addLog: addMileageLog,
    updateLog: updateMileageLog,
    deleteLog: deleteMileageLog,
  } = useMileageTracker(currentUser?.uid, activeVehicle?.id);

  const error = vehiclesError || recordsError;

  // Road tax alerts cover every vehicle, not just the selected one
  const roadTaxAlerts = useMemo(() => getRoadTaxAlerts(vehicles), [vehicles]);
  const notificationPrefs = useNotificationPrefs(currentUser?.uid);
  const roadTaxNotifications = useRoadTaxNotifications(roadTaxAlerts, t, {
    userId: currentUser?.uid,
    language,
    roadTaxEnabled: notificationPrefs.loaded && notificationPrefs.prefs.roadTax,
  });
  // undefined = renew form closed; null = open with the most urgent vehicle preselected
  const [renewVehicleId, setRenewVehicleId] = useState<string | null | undefined>(undefined);
  const [toast, setToast] = useState<string | null>(null);

  // Road tax renewal and the tabs a notification opens are rider screens, so these leave Admin mode
  const openRenewRoadTax = (vehicleId: string | null) => {
    setViewMode('rider');
    setRenewVehicleId(vehicleId);
    setActiveTab('overview');
  };

  const handleNotificationTap = (sendId: string, openTab: string) => {
    if (NOTIFICATION_TABS.includes(openTab as MainTab)) {
      setViewMode('rider');
      setActiveTab(openTab as MainTab);
    }
    if (sendId) setPendingTapSendId(sendId);
  };

  // Waits for sign-in, because the page is still loading the account when opened from a notification
  useEffect(() => {
    if (!pendingTapSendId || !currentUser) return;
    setPendingTapSendId(null);
    import('./utils/notificationTap').then(({ recordNotificationTap }) => recordNotificationTap(pendingTapSendId));
  }, [pendingTapSendId, currentUser]);

  // Tapping a road tax phone notification lands here: via URL when the app was closed,
  // or via a service worker message when it was already open.
  // Tapping an admin notification lands the same way, opening the tab the admin chose.
  // The URL waits for sign-in, because switching to Rider mode is remembered per account.
  useEffect(() => {
    if (!currentUser?.uid) return;
    const params = new URLSearchParams(window.location.search);
    if (params.has('renewRoadTax')) {
      openRenewRoadTax(params.get('renewRoadTax') || null);
      window.history.replaceState(null, '', window.location.pathname);
    }
    if (params.has('notificationTab')) {
      handleNotificationTap(params.get('notificationSend') || '', params.get('notificationTab') || '');
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [currentUser?.uid]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'renewRoadTax') {
        openRenewRoadTax(event.data.vehicleId || null);
      } else if (event.data?.type === 'customNotification') {
        handleNotificationTap(event.data.sendId || '', event.data.openTab || '');
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [setViewMode]);

  // Connecting Google on a phone comes back as a fresh page load, so a failure surfaces here
  // (a failed sign-in, with nobody logged in yet, is shown by AuthPage instead)
  useEffect(() => {
    if (!redirectError || !currentUser) return;
    const message = getAuthErrorMessage(redirectError, t);
    if (message) alert(message);
    clearRedirectError();
  }, [redirectError, currentUser]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const handleLogout = async () => {
    // Stop pushes to this device; a failure here must never block signing out
    if (currentUser) {
      await unregisterPushToken(currentUser.uid).catch(err => console.error('Failed to remove push token:', err));
    }
    await logout();
  };

  const handleRenewRoadTax = async (vehicleId: string, newExpiry: string) => {
    await updateVehicle(vehicleId, { roadTaxExpiry: newExpiry });
    setRenewVehicleId(undefined);
    setToast(fillTemplate(t.roadTaxRenewedUntil, { date: formatRoadTaxDate(newExpiry) }));
  };

  const handleAddMileageLog = async (log: Parameters<typeof addMileageLog>[0]) => {
    await addMileageLog(log);
    if (activeVehicle && log.odometer > activeVehicle.currentOdometer) {
      await updateVehicle(activeVehicle.id, { currentOdometer: log.odometer });
    }
  };

  const handleUpdateMileageLog = async (id: string, updates: Parameters<typeof updateMileageLog>[1]) => {
    await updateMileageLog(id, updates);
    if (activeVehicle && updates.odometer && updates.odometer > activeVehicle.currentOdometer) {
      await updateVehicle(activeVehicle.id, { currentOdometer: updates.odometer });
    }
  };

  // Someone last in Admin mode waits for their role, rather than seeing the rider screens flash first
  if (!appReady || (viewMode === 'admin' && !roleLoaded)) {
    return <LoadingScreen fadeOut={false} />;
  }

  if (!currentUser) {
    return (
      <>
        {showSplash && <LoadingScreen fadeOut={appReady} />}
        <AuthPage />
      </>
    );
  }

  const handleAddRecord = async (record: Omit<MaintenanceRecord, 'id'>) => {
    try {
      if (!currentUser?.uid) {
        alert(t.mustBeLoggedIn);
        return;
      }

      if (!activeVehicle) {
        alert(t.pleaseSelectVehicle);
        return;
      }

      // Add the record
      await addRecord(record);

      // Update vehicle odometer if the new reading is higher
      if (record.kilometers > activeVehicle.currentOdometer) {
        await updateVehicle(activeVehicle.id, { currentOdometer: record.kilometers });
      }
    } catch (error: any) {
      console.error('Failed to add record:', error);
      alert(error.message || 'Failed to add maintenance record. Please try again.');
    }
  };

  const handleUpdateRecord = async (id: string, record: Omit<MaintenanceRecord, 'id'>) => {
    try {
      if (!currentUser?.uid) {
        alert(t.mustBeLoggedIn);
        return;
      }

      if (!activeVehicle) {
        alert(t.pleaseSelectVehicle);
        return;
      }

      // Update the record
      await updateRecord(id, record);

      // Update vehicle odometer if the new reading is higher
      if (record.kilometers > activeVehicle.currentOdometer) {
        await updateVehicle(activeVehicle.id, { currentOdometer: record.kilometers });
      }

      // Clear editing state
      setEditingRecord(null);
    } catch (error: any) {
      console.error('Failed to update record:', error);
      alert(error.message || 'Failed to update maintenance record. Please try again.');
    }
  };

  const handleEditRecord = (record: MaintenanceRecord) => {
    setEditingRecord(record);
    // MaintenanceForm only renders on the overview tab - jump there so the edit form is visible
    setActiveTab('overview');
    // Scroll to top to show the form
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCancelEdit = () => {
    setEditingRecord(null);
  };

  const handleDeleteRecord = async (id: string) => {
    if (window.confirm(t.confirmDelete)) {
      try {
        await deleteRecord(id);
      } catch (error: any) {
        console.error('Failed to delete record:', error);
        alert(error.message || 'Failed to delete record. Please try again.');
      }
    }
  };

  const handleQuickAction = (action: QuickAction) => {
    if (action === 'renewRoadTax') {
      setRenewVehicleId(null);
    } else if (action === 'addReminder') {
      setActiveTab('reminders');
      setOpenReminderFormTrigger(n => n + 1);
    } else if (action === 'addMileage') {
      setActiveTab('mileage');
      setOpenMileageFormTrigger(n => n + 1);
    } else {
      setActiveTab('overview');
      if (action === 'addRecord') {
        setOpenChoiceTrigger(n => n + 1);
      } else {
        setOpenScannerTrigger(n => n + 1);
      }
    }
  };

  const headerActions = (
    <>
      <AnnouncementSystem
        userId={currentUser.uid}
        roadTaxAlerts={roadTaxAlerts}
        onRenewRoadTax={openRenewRoadTax}
      />
      <SettingsButton
        viewMode={viewMode}
        onChangeViewMode={setViewMode}
        onOpenNotifications={() => setShowNotificationSettings(true)}
      />
      <button
        onClick={handleLogout}
        className="flex items-center gap-1 sm:gap-2 text-slate-600 dark:text-slate-300 hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors p-2 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700/50"
        aria-label={t.logout}
      >
        <LogoutIcon className="w-4 h-4 sm:w-5 sm:h-5" />
      </button>
    </>
  );

  const notificationSettings = showNotificationSettings && (
    <NotificationSettings
      permission={roadTaxNotifications.permission}
      onRequestPermission={roadTaxNotifications.requestPermission}
      prefs={notificationPrefs.prefs}
      onChangePref={notificationPrefs.setPref}
      onClose={() => setShowNotificationSettings(false)}
    />
  );

  if (viewMode === 'admin' && isAdminRole(role)) {
    return (
      <>
        {showSplash && <LoadingScreen fadeOut={appReady} />}
        <React.Suspense fallback={<LoadingScreen fadeOut={false} />}>
          <AdminPanel headerActions={headerActions} />
        </React.Suspense>
        {notificationSettings}
      </>
    );
  }

  return (
    <>
      {showSplash && <LoadingScreen fadeOut={appReady} />}
      <div className="min-h-screen min-h-[100dvh] bg-slate-100 dark:bg-slate-900 font-sans transition-colors duration-200">
      <header className="bg-white/80 dark:bg-slate-800/50 backdrop-blur-sm p-3 sm:p-4 sticky top-0 z-10 shadow-md dark:shadow-slate-900/50 transition-colors duration-200">
        <div className="container mx-auto flex items-center justify-between gap-2">
          {/* Logo and Title - Mobile optimized */}
          <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
            <img
              src="/icons/icon-192x192.png"
              alt="MyMotoLog"
              className="w-10 h-10 sm:w-12 sm:h-12 md:w-14 md:h-14 rounded-full"
            />
            <h1 className="text-lg sm:text-xl md:text-2xl lg:text-3xl font-bold text-slate-800 dark:text-slate-100 tracking-wider">
              {t.appName}
            </h1>
          </div>

          {/* ✅ UPDATED: Right side controls with new components */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* ✅ NEW: Vehicle Selector (replaces static vehicle indicator) */}
            <VehicleSelector
              vehicles={vehicles}
              activeVehicle={activeVehicle}
              onSelectVehicle={setActive}
              onManageVehicles={() => setShowVehicleManager(true)}
            />

            {headerActions}
          </div>
        </div>
      </header>

      {/* Tab Navigation - Desktop/tablet only; mobile uses BottomNav instead */}
      <div className="hidden md:block container mx-auto px-3 sm:px-6 pt-4 sm:pt-6">
        <div className="flex gap-2 mb-4 sm:mb-6 overflow-x-auto pb-2 scrollbar-hide">
          <button
            onClick={() => setActiveTab('overview')}
            className={`px-3 sm:px-4 py-2 rounded-lg font-medium transition-colors whitespace-nowrap text-sm sm:text-base flex-shrink-0 ${activeTab === 'overview'
              ? 'bg-cyan-500 text-white shadow-lg'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
              }`}
          >
            📊 {t.overview}
          </button>

          <button
            onClick={() => setActiveTab('analytics')}
            className={`px-3 sm:px-4 py-2 rounded-lg font-medium transition-colors whitespace-nowrap text-sm sm:text-base flex-shrink-0 ${activeTab === 'analytics'
              ? 'bg-purple-500 text-white shadow-lg'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
              }`}
          >
            📈 {t.analytics || 'Analytics'}
          </button>

          <button
            onClick={() => setActiveTab('mileage')}
            className={`px-3 sm:px-4 py-2 rounded-lg font-medium transition-colors whitespace-nowrap text-sm sm:text-base flex-shrink-0 ${activeTab === 'mileage'
              ? 'bg-amber-500 text-white shadow-lg'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
              }`}
          >
            &#9981; {t.mileage || 'Mileage'}
          </button>

          <button
            onClick={() => setActiveTab('reminders')}
            className={`px-3 sm:px-4 py-2 rounded-lg font-medium transition-colors whitespace-nowrap text-sm sm:text-base flex-shrink-0 ${activeTab === 'reminders'
              ? 'bg-violet-500 text-white shadow-lg'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
              }`}
          >
            🔔 {t.reminders}
            {reminders.filter(r => !r.dismissed && r.isActive).length > 0 && (
              <span className="ml-2 bg-red-500 text-white text-xs px-2 py-0.5 rounded-full">
                {reminders.filter(r => !r.dismissed && r.isActive).length}
              </span>
            )}
          </button>
        </div>
      </div>

      <main className="container mx-auto p-3 sm:p-6 md:p-8 pb-24 md:pb-8">
        <div className="max-w-6xl mx-auto">
          {error && (
            <div className="bg-red-100 dark:bg-red-900/50 border border-red-300 dark:border-red-700 text-red-800 dark:text-red-300 px-4 py-3 rounded-lg mb-4 text-sm sm:text-base">
              {error}
            </div>
          )}

          {activeTab === 'overview' && (
            <>
              <EmailVerifyBanner />
              <RoadTaxAlert
                alerts={roadTaxAlerts}
                onRenew={setRenewVehicleId}
                showNotifyPrompt={roadTaxNotifications.showPermissionPrompt}
                onAllowNotify={roadTaxNotifications.requestPermission}
                onDismissNotifyPrompt={roadTaxNotifications.dismissPrompt}
              />
              {vehiclesLoading ? (
                <div className="text-center py-12 bg-white dark:bg-slate-800 rounded-lg shadow-md">
                  <Spinner size="lg" />
                </div>
              ) : activeVehicle ? (
                <>
                  <Overview
                    records={records}
                    activeVehicle={activeVehicle}
                    costSummary={costSummary}
                    onViewAll={() => setActiveTab('history')}
                  />
                  <MaintenanceForm
                    onAddRecord={handleAddRecord}
                    onUpdateRecord={handleUpdateRecord}
                    vehicles={vehicles}
                    activeVehicle={activeVehicle}
                    editingRecord={editingRecord}
                    onCancelEdit={handleCancelEdit}
                    openChoiceTrigger={openChoiceTrigger}
                    openScannerTrigger={openScannerTrigger}
                    onSelectVehicle={setActive}
                  />
                  <AISuggestion
                    records={records}
                    activeVehicle={activeVehicle}
                    onAddReminder={addReminder}
                    userId={currentUser.uid}
                  />
                </>
              ) : (
                <div className="text-center py-12 bg-white dark:bg-slate-800 rounded-lg shadow-md">
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-700 dark:text-slate-300 mb-4">
                    {t.welcomeTitle}
                  </h2>
                  <p className="text-slate-600 dark:text-slate-400 mb-6 text-sm sm:text-base px-4">
                    {t.welcomeMessage}
                  </p>
                  <button
                    onClick={() => setShowVehicleManager(true)}
                    className="bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-white font-bold py-3 px-6 rounded-lg shadow-lg transition-all duration-200 transform hover:scale-105"
                  >
                    {t.addFirstVehicle}
                  </button>
                </div>
              )}
            </>
          )}

          {activeTab === 'analytics' && (
            <AnalyticsDashboard
              records={records}
              activeVehicle={activeVehicle}
              onAddReminder={addReminder}
              userId={currentUser.uid}
            />
          )}

          {activeTab === 'mileage' && (
            <MileageTracker
              logs={mileageLogs}
              stats={mileageStats}
              loading={mileageLoading}
              activeVehicle={activeVehicle}
              reminders={reminders}
              maintenanceRecords={records}
              onAddLog={handleAddMileageLog}
              onUpdateLog={handleUpdateMileageLog}
              onDeleteLog={deleteMileageLog}
              openFormTrigger={openMileageFormTrigger}
            />
          )}

          {activeTab === 'reminders' && (
            <ReminderManager
              reminders={reminders}
              vehicles={vehicles}
              activeVehicle={activeVehicle}
              onAddReminder={addReminder}
              onUpdateReminder={updateReminder}
              onDeleteReminder={deleteReminder}
              onDismissReminder={dismissReminder}
              userId={currentUser.uid}
              openFormTrigger={openReminderFormTrigger}
            />
          )}

          {activeTab === 'history' && (
            <ServiceHistory
              records={records}
              onEditRecord={handleEditRecord}
              onDeleteRecord={handleDeleteRecord}
              onBack={() => setActiveTab('overview')}
            />
          )}
        </div>
      </main>

      <BottomNav
        activeTab={activeTab}
        onTabChange={setActiveTab}
        reminderCount={reminders.filter(r => !r.dismissed && r.isActive).length}
        onQuickAction={handleQuickAction}
        roadTaxAlerts={roadTaxAlerts}
      />

      <div className="pb-20 md:pb-0">
        <Footer />
      </div>

      <InstallPrompt />

      {showVehicleManager && (
        <VehicleManagerModal
          vehicles={vehicles}
          activeVehicle={activeVehicle}
          onAddVehicle={addVehicle}
          onUpdateVehicle={updateVehicle}
          onDeleteVehicle={deleteVehicle}
          onSetActive={setActive}
          userId={currentUser.uid}
          records={records}
          onClose={() => setShowVehicleManager(false)}
        />
      )}

      {renewVehicleId !== undefined && roadTaxAlerts.length > 0 && (
        <RenewRoadTaxModal
          alerts={roadTaxAlerts}
          initialVehicleId={renewVehicleId}
          onSave={handleRenewRoadTax}
          onClose={() => setRenewVehicleId(undefined)}
        />
      )}

      {notificationSettings}

      {toast && (
        <div className="fixed top-4 inset-x-4 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-50 flex justify-center pointer-events-none">
          <div className="flex items-center gap-2 bg-slate-900 dark:bg-slate-100 text-slate-100 dark:text-slate-900 text-sm font-medium px-4 py-3 rounded-lg shadow-2xl animate-fade-in" role="status">
            <span className="w-5 h-5 rounded-full bg-green-600 text-white flex items-center justify-center text-xs">✓</span>
            {toast}
          </div>
        </div>
      )}
      </div>
    </>
  );
}

export default App;