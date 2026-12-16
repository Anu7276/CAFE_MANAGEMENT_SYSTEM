import React, { useState, useEffect } from 'react';
import { useSocketState } from '../context/SocketContext';
import { playOrderChime, unlockAudio } from '../utils/audioChime';
import api from '../api/client';
import AdminCharts from '../components/AdminCharts';
import {
  Clock,
  CheckCircle2,
  AlertCircle,
  LogOut,
  UtensilsCrossed,
  QrCode,
  BarChart3,
  Users,
  Settings as SettingsIcon,
  Plus,
  Trash2,
  Edit,
  Eye,
  EyeOff,
  Printer,
  TrendingUp,
  DollarSign,
  ShoppingBag,
  ExternalLink,
  ShieldCheck,
  Power,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  RotateCcw,
  FileText,
  Coffee
} from 'lucide-react';

const TABS = [
  { id: 'kds', label: 'Kitchen KDS', icon: UtensilsCrossed, roles: ['owner', 'manager', 'kitchen', 'cashier', 'staff', 'admin'] },
  { id: 'menu', label: 'Menu Items', icon: ShoppingBag, roles: ['owner', 'manager', 'staff', 'admin'] },
  { id: 'tables', label: 'Tables & QR', icon: QrCode, roles: ['owner', 'manager', 'cashier', 'staff', 'admin'] },
  { id: 'reports', label: 'Sales Reports', icon: BarChart3, roles: ['owner', 'manager', 'admin'] },
  { id: 'staff', label: 'Staff Accounts', icon: Users, roles: ['owner', 'admin'] },
  { id: 'audit', label: 'Audit Logs', icon: FileText, roles: ['owner', 'admin'] },
  { id: 'settings', label: 'Store Controls', icon: SettingsIcon, roles: ['owner', 'manager', 'staff', 'admin'] }
];

export default function AdminDashboardPage() {
  const { socket, isConnected, isReconnecting, onReconnect } = useSocketState();

  // Audio chime state
  const [soundEnabled, setSoundEnabled] = useState(() => {
    return localStorage.getItem('emerald_sound_enabled') !== 'false';
  });

  // Auth state
  const [currentUser, setCurrentUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Active view
  const [activeTab, setActiveTab] = useState('kds');

  // KDS Orders state
  const [orders, setOrders] = useState([]);
  const [orderFilter, setOrderFilter] = useState('all');
  const [kdsNow, setKdsNow] = useState(() => Date.now());

  // Menu Items state
  const [menuItems, setMenuItems] = useState([]);
  const [menuView, setMenuView] = useState('cards');
  const [categories, setCategories] = useState([]);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [itemForm, setItemForm] = useState({
    name: '',
    category: 'coffee',
    price: '',
    description: '',
    emoji: '☕',
    isVeg: true,
    isAvailable: true,
    image: '',
    imageFile: null
  });

  // Tables state
  const [tables, setTables] = useState([]);
  const [qrModalTable, setQrModalTable] = useState(null);

  // Reports state
  const [reports, setReports] = useState(null);
  const [reportStartDate, setReportStartDate] = useState('');
  const [reportEndDate, setReportEndDate] = useState('');

  // Audit logs state
  const [auditLogs, setAuditLogs] = useState([]);

  // Refund modal state
  const [refundModalOrder, setRefundModalOrder] = useState(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('Customer requested refund');
  const [refundLoading, setRefundLoading] = useState(false);

  // Staff state
  const [staffList, setStaffList] = useState([]);
  const [newStaffModal, setNewStaffModal] = useState(false);
  const [newStaffForm, setNewStaffForm] = useState({ name: '', email: '', password: '', role: 'staff' });

  // Store Settings state
  const [settings, setSettings] = useState(null);

  // 1. Initial Authentication Check
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const res = await api.get('/auth/me');
        if (res.data.success) {
          setCurrentUser(res.data.data);
          // Authenticate socket for staff room
          if (socket) {
            const token = localStorage.getItem('emerald_token');
            if (token) socket.emit('auth:staff', token);
          }
        }
      } catch (err) {
        setCurrentUser(null);
      } finally {
        setAuthChecking(false);
      }
    };
    checkAuth();
  }, [socket]);

  // 2. Data Fetching based on tab & auth
  useEffect(() => {
    if (!currentUser) return;

    if (activeTab === 'kds') fetchOrders();
    if (activeTab === 'menu') fetchMenuItems();
    if (activeTab === 'tables') fetchTables();
    if (activeTab === 'reports') fetchReports();
    if (activeTab === 'staff') fetchStaff();
    if (activeTab === 'audit') fetchAuditLogs();
    if (activeTab === 'settings') fetchSettings();
  }, [currentUser, activeTab]);

  // 3. Socket real-time event listeners with chime and reconnect auto-refetch
  useEffect(() => {
    if (!socket || !currentUser) return;

    socket.on('order:created', (newOrder) => {
      setOrders((prev) => [newOrder, ...prev]);
      if (soundEnabled) {
        playOrderChime();
      }
    });

    socket.on('order:updated', (updatedOrder) => {
      setOrders((prev) => prev.map((o) => (o._id === updatedOrder._id ? updatedOrder : o)));
    });

    socket.on('order:refunded', (refundedOrder) => {
      setOrders((prev) => prev.map((o) => (o._id === refundedOrder._id ? refundedOrder : o)));
    });

    socket.on('settings:updated', (updatedSettings) => {
      setSettings(updatedSettings);
    });

    return () => {
      socket.off('order:created');
      socket.off('order:updated');
      socket.off('order:refunded');
      socket.off('settings:updated');
    };
  }, [socket, currentUser, soundEnabled]);

  // 4. Auto-refetch current orders when connection drops and reconnects
  useEffect(() => {
    if (!onReconnect || !currentUser) return;
    const unsubscribe = onReconnect(() => {
      console.log('[KDS] Real-time connection restored: auto-refetching orders...');
      fetchOrders();
      if (activeTab === 'menu') fetchMenuItems();
      if (activeTab === 'reports') fetchReports();
    });
    return unsubscribe;
  }, [onReconnect, currentUser, activeTab]);

  // 5. Polling fallback when WebSocket disconnected (every 15s)
  useEffect(() => {
    if (isConnected || !currentUser) return;
    const interval = setInterval(() => {
      fetchOrders();
    }, 15000);
    return () => clearInterval(interval);
  }, [isConnected, currentUser]);

  useEffect(() => {
    if (!currentUser || activeTab !== 'kds') return undefined;
    const timer = setInterval(() => setKdsNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [currentUser, activeTab]);

  // API Call Handlers
  const handleLogin = async (e) => {
    e.preventDefault();
    const email = loginEmail.trim();
    if (!email || !loginPassword) {
      setLoginError('Please enter your staff email and password.');
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setLoginError('Please enter a valid staff email address.');
      return;
    }
    setLoginLoading(true);
    setLoginError('');
    try {
      const res = await api.post('/auth/login', { email, password: loginPassword });
      if (res.data.success) {
        localStorage.setItem('emerald_token', res.data.token);
        setCurrentUser(res.data.user);
        if (socket) socket.emit('auth:staff', res.data.token);
      }
    } catch (err) {
      setLoginError(err.response?.data?.message || 'Unable to sign in. Check your credentials and try again.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {}
    localStorage.removeItem('emerald_token');
    setCurrentUser(null);
  };

  const fetchOrders = async () => {
    try {
      const res = await api.get('/orders');
      setOrders(res.data.data || []);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchMenuItems = async () => {
    try {
      const res = await api.get('/items', { params: { includeDeleted: true } });
      setMenuItems(res.data.data || []);
      setCategories(res.data.categories || []);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchTables = async () => {
    try {
      const res = await api.get('/tables');
      setTables(res.data.data || []);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchReports = async () => {
    try {
      const params = {};
      if (reportStartDate) params.startDate = reportStartDate;
      if (reportEndDate) params.endDate = reportEndDate;
      const res = await api.get('/reports/summary', { params });
      setReports(res.data.data);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchAuditLogs = async () => {
    try {
      const res = await api.get('/settings/audit-logs', { params: { limit: 100 } });
      setAuditLogs(res.data.data || []);
    } catch (err) {
      console.error(err);
    }
  };

  const handleConfirmRefund = async (e) => {
    e.preventDefault();
    if (!refundModalOrder || refundLoading) return;
    setRefundLoading(true);
    try {
      const amt = Number(refundAmount);
      const res = await api.post(`/orders/${refundModalOrder._id}/refund`, {
        amount: amt,
        reason: refundReason
      });
      if (res.data.success) {
        setOrders((prev) => prev.map((o) => (o._id === refundModalOrder._id ? res.data.data.order : o)));
        setRefundModalOrder(null);
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Refund failed');
    } finally {
      setRefundLoading(false);
    }
  };

  const fetchStaff = async () => {
    try {
      const res = await api.get('/auth/staff');
      setStaffList(res.data.data || []);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchSettings = async () => {
    try {
      const res = await api.get('/settings');
      setSettings(res.data.data);
    } catch (err) {
      console.error(err);
    }
  };

  const updateOrderStatus = async (orderId, newStatus) => {
    try {
      await api.patch(`/orders/${orderId}/status`, { status: newStatus });
      setOrders((prev) => prev.map((o) => (o._id === orderId ? { ...o, status: newStatus } : o)));
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update order status');
    }
  };

  const getOrderAge = (order) => Math.max(0, Math.floor((kdsNow - new Date(order.createdAt).getTime()) / 60000));
  const getOrderPriority = (order) => {
    const age = getOrderAge(order);
    if (order.status === 'new' && age >= 10) return 'urgent';
    if (order.status === 'preparing' && age >= 20) return 'urgent';
    if (age >= 5) return 'attention';
    return 'normal';
  };
  const getPrepEstimate = (order) => {
    if (order.status === 'ready' || order.status === 'served') return 'Ready to serve';
    const target = order.status === 'preparing' ? 15 : 20;
    return `Est. ${Math.max(1, target - getOrderAge(order))} min`;
  };

  const handleMarkPaid = async (orderId, paymentMethod = 'cash') => {
    try {
      const res = await api.patch(`/orders/${orderId}/mark-paid`, { paymentMethod });
      setOrders((prev) => prev.map((o) => (o._id === orderId ? res.data.data : o)));
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to mark order as paid');
    }
  };

  const toggleItemAvailability = async (item) => {
    try {
      const res = await api.patch(`/items/${item._id}/availability`, { isAvailable: !item.isAvailable });
      setMenuItems((prev) => prev.map((i) => (i._id === item._id ? res.data.data : i)));
    } catch (err) {
      alert('Failed to toggle availability');
    }
  };

  const handleDeleteItem = async (itemId) => {
    if (!confirm('Are you sure you want to soft-delete this item?')) return;
    try {
      await api.delete(`/items/${itemId}`);
      fetchMenuItems();
    } catch (err) {
      alert('Failed to delete item');
    }
  };

  const handleRestoreItem = async (itemId) => {
    try {
      await api.patch(`/items/${itemId}/restore`);
      fetchMenuItems();
    } catch (err) {
      alert('Failed to restore item');
    }
  };

  const handleSaveItem = async (e) => {
    e.preventDefault();
    try {
      const formData = new FormData();
      formData.append('name', itemForm.name);
      formData.append('category', itemForm.category);
      formData.append('price', itemForm.price);
      formData.append('description', itemForm.description);
      formData.append('emoji', itemForm.emoji);
      formData.append('isVeg', itemForm.isVeg);
      formData.append('isAvailable', itemForm.isAvailable);
      if (itemForm.imageFile) {
        formData.append('imageFile', itemForm.imageFile);
      } else if (itemForm.image) {
        formData.append('image', itemForm.image);
      }

      if (editingItem) {
        await api.put(`/items/${editingItem._id}`, formData);
      } else {
        await api.post('/items', formData);
      }

      setItemModalOpen(false);
      setEditingItem(null);
      fetchMenuItems();
    } catch (err) {
      alert(err.response?.data?.message || 'Error saving menu item');
    }
  };

  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsSuccess, setSettingsSuccess] = useState('');

  const handleToggleAcceptingOrders = async () => {
    if (!settings) return;
    try {
      const res = await api.patch('/settings', { acceptingOrders: !settings.acceptingOrders });
      setSettings(res.data.data);
    } catch (err) {
      alert('Failed to update store master switch');
    }
  };

  const handleToggleOnlinePayment = async () => {
    if (!settings) return;
    try {
      const current = settings.onlinePaymentEnabled !== false;
      const res = await api.patch('/settings', { onlinePaymentEnabled: !current });
      setSettings(res.data.data);
    } catch (err) {
      alert('Failed to update online payment switch');
    }
  };

  const handleSaveBusinessSettings = async (e) => {
    e.preventDefault();
    if (!settings) return;
    setSettingsSaving(true);
    setSettingsSuccess('');
    try {
      const res = await api.patch('/settings', {
        cafeName: settings.cafeName,
        tagline: settings.tagline,
        gstin: settings.gstin,
        fssai: settings.fssai,
        address: settings.address,
        phone: settings.phone,
        cgstRate: Number(settings.cgstRate) || 2.5,
        sgstRate: Number(settings.sgstRate) || 2.5
      });
      setSettings(res.data.data);
      setSettingsSuccess('Business details and tax settings updated successfully!');
      setTimeout(() => setSettingsSuccess(''), 4000);
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update business settings');
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    try {
      await api.post('/auth/staff', newStaffForm);
      setNewStaffModal(false);
      setNewStaffForm({ name: '', email: '', password: '', role: 'staff' });
      fetchStaff();
    } catch (err) {
      alert(err.response?.data?.message || 'Error creating staff');
    }
  };

  const handleDeleteStaff = async (id) => {
    if (!confirm('Delete this staff account?')) return;
    try {
      await api.delete(`/auth/staff/${id}`);
      fetchStaff();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to remove staff');
    }
  };

  // Render Login Screen if unauthenticated
  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#06140e] flex items-center justify-center text-white">
        <span className="animate-pulse text-sm">Authenticating staff session...</span>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <main className="min-h-screen bg-[#071a12] flex items-center justify-center px-4 py-8 sm:p-6 text-white">
        <div className="w-full max-w-[420px] bg-[#0b241a] border border-[#244638] rounded-[18px] px-5 py-6 sm:px-8 sm:py-8 shadow-2xl">
          <div className="text-center mb-6">
            <Coffee aria-hidden="true" className="mx-auto mb-2 h-9 w-9 text-[#d9e6df]" strokeWidth={1.7} />
            <h1 className="text-[18px] font-extrabold tracking-[-0.02em]">Café Emerald Management</h1>
            <p className="text-[11px] text-white/55 mt-1">Staff &amp; Owner Portal · Authenticated Access</p>
          </div>

          {loginError && (
            <div role="alert" className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
              {loginError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="staff-email" className="text-[10px] font-bold text-white/55 uppercase tracking-[0.08em] block mb-1.5">
                Staff Email
              </label>
              <input
                type="email"
                id="staff-email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
                autoComplete="email"
                className="w-full h-[35px] bg-[#061710] border border-[#19392c] rounded-[10px] px-3 text-sm text-white focus:outline-none focus:border-[#38d39f] focus:ring-1 focus:ring-[#38d39f]/30 transition"
              />
            </div>

            <div>
              <label
                htmlFor="staff-password"
                className="text-[10px] font-bold text-white/55 uppercase tracking-[0.08em] block mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="staff-password"
                  type={showPassword ? 'text' : 'password'}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  className="w-full h-[35px] bg-[#061710] border border-[#19392c] rounded-[10px] pl-3 pr-10 text-sm text-white focus:outline-none focus:border-[#38d39f] focus:ring-1 focus:ring-[#38d39f]/30 transition"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-white/45 hover:text-[#38d39f] transition"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loginLoading}
              className="w-full h-[38px] rounded-full bg-[#38d39f] text-[#071a12] font-bold text-[12px] hover:bg-[#63e0b1] transition shadow-lg shadow-[#38d39f]/20 disabled:opacity-50 mt-2"
            >
              {loginLoading ? (
                <span className="inline-flex items-center justify-center gap-2">
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#071a12]/30 border-t-[#071a12]" />
                  Signing in...
                </span>
              ) : (
                'Sign In to Portal'
              )}
            </button>

            <div className="mt-3 text-right">
              <button
                type="button"
                onClick={() => window.alert('Please contact your café owner or manager to reset your password.')}
                className="text-[11px] text-[#38d39f]/80 hover:text-[#63e0b1] transition"
              >
                Forgot password?
              </button>
            </div>
          </form>

          <div className="mt-5 text-center">
            <a href="/" className="text-xs text-white/40 hover:text-white transition">
              ← Return to Customer Ordering
            </a>
          </div>
        </div>
      </main>
    );
  }

  // Authenticated Admin Dashboard Layout
  return (
    <div className="min-h-screen bg-[#06140e] text-white flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[#06140e]/95 backdrop-blur-md border-b border-white/10 px-6 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="text-2xl">☕</span>
          <div>
            <h1 className="text-base font-extrabold tracking-tight">CAFÉ EMERALD ADMIN</h1>
            <div className="flex items-center gap-2 text-[11px] text-white/60">
              <span className="text-mintGreen font-semibold">{currentUser.name}</span>
              <span>•</span>
              <span className="uppercase tracking-wider px-1.5 py-0.2 rounded bg-white/10 text-[10px]">
                {currentUser.role}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Realtime WebSocket Connection Pill */}
          <div
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
              isConnected
                ? 'bg-emerald-500/15 border-emerald-500/30 text-mintGreen'
                : isReconnecting
                ? 'bg-amber-500/15 border-amber-500/30 text-amber-300 animate-pulse'
                : 'bg-red-500/15 border-red-500/30 text-coralRed'
            }`}
            title={isConnected ? 'Live WebSocket Connected' : 'Polling Fallback Active'}
          >
            {isConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            <span className="hidden sm:inline">
              {isConnected ? 'Live WS' : isReconnecting ? 'Reconnecting (Polling)' : 'Offline (Polling)'}
            </span>
          </div>

          {/* Sound Alert Toggle */}
          <button
            onClick={() => {
              unlockAudio();
              const next = !soundEnabled;
              setSoundEnabled(next);
              localStorage.setItem('emerald_sound_enabled', String(next));
              if (next) playOrderChime();
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
              soundEnabled
                ? 'bg-mintGreen/15 border-mintGreen/30 text-mintGreen hover:bg-mintGreen/25'
                : 'bg-white/5 border-white/10 text-white/40 hover:bg-white/10'
            }`}
            title={soundEnabled ? 'Order sound alert ON (click to mute)' : 'Order sound alert OFF (click to enable)'}
          >
            {soundEnabled ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
            <span className="hidden md:inline">{soundEnabled ? 'Chime ON' : 'Chime OFF'}</span>
          </button>

          {/* Quick Master Switch Status Pill */}
          {settings && (
            <button
              onClick={handleToggleAcceptingOrders}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition border ${
                settings.acceptingOrders
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-mintGreen hover:bg-emerald-500/25'
                  : 'bg-red-500/15 border-red-500/30 text-coralRed hover:bg-red-500/25'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{settings.acceptingOrders ? 'Store Active (Accepting)' : 'Store Paused'}</span>
            </button>
          )}

          <a
            href="/?table=1"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 text-xs font-semibold hover:bg-white/20 transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Customer Menu</span>
          </a>

          <button
            onClick={handleLogout}
            className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/5 hover:bg-red-500/20 text-xs text-white/70 hover:text-red-300 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      {/* Navigation Sub-header Tabs */}
      <div className="bg-[#0b241a] border-b border-white/10 px-6 overflow-x-auto flex gap-1">
        {TABS.filter((tab) => !tab.roles || tab.roles.includes(currentUser?.role || 'staff')).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 whitespace-nowrap transition ${
                isActive
                  ? 'border-mintGreen text-mintGreen bg-white/5'
                  : 'border-transparent text-white/60 hover:text-white hover:bg-white/5'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Tab Content */}
      <main className="flex-1 p-6">
        {/* 1. KDS TAB */}
        {activeTab === 'kds' && (
          <div>
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-xl font-extrabold tracking-tight">Kitchen Display System (KDS)</h2>
                <p className="text-xs text-white/60">Live orders pipeline with instant status progression</p>
                <p className="mt-1 text-[10px] text-mintGreen/70">New orders rise to the top automatically · amber cards need attention</p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={fetchOrders} className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 text-white/60 hover:bg-white/10 hover:text-white text-[11px] font-bold transition" title="Refresh kitchen queue">
                  <RotateCcw className="w-3 h-3" /> Refresh
                </button>
                <div className="hidden xl:flex items-center gap-3 mr-2 text-[11px] text-white/55">
                  <span><strong className="text-amber-300">{orders.filter((o) => o.status === 'new').length}</strong> new</span>
                  <span><strong className="text-blue-300">{orders.filter((o) => o.status === 'preparing').length}</strong> cooking</span>
                </div>
                {['all', 'priority', 'new', 'preparing', 'ready', 'served'].map((st) => (
                  <button
                    key={st}
                    onClick={() => setOrderFilter(st)}
                    className={`px-3 py-1 rounded-full text-xs font-bold uppercase transition ${
                      orderFilter === st
                        ? 'bg-mintGreen text-[#071a12]'
                        : 'bg-white/5 text-white/60 hover:bg-white/10'
                    }`}
                  >
                      {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {orders
                .filter((o) => {
                  if (orderFilter === 'priority') return ['urgent', 'attention'].includes(getOrderPriority(o));
                  return orderFilter === 'all' ? o.status !== 'served' && o.status !== 'rejected' : o.status === orderFilter;
                })
                .sort((a, b) => {
                  const rank = { urgent: 0, attention: 1, normal: 2 };
                  return rank[getOrderPriority(a)] - rank[getOrderPriority(b)] || new Date(a.createdAt) - new Date(b.createdAt);
                })
                .map((order) => (
                  <div
                    key={order._id}
                    className={`bg-[#0b241a] rounded-2xl border p-4 flex flex-col justify-between shadow-lg ${getOrderPriority(order) === 'urgent' ? 'border-amber-400/70 shadow-amber-950/30' : getOrderPriority(order) === 'attention' ? 'border-blue-400/40' : 'border-white/10'}`}
                  >
                    <div>
                      <div className="flex items-center justify-between pb-2 border-b border-white/10 mb-2">
                        <div>
                          <span className="text-xs text-mintGreen font-extrabold block">Table {order.table}</span>
                          <h4 className="text-base font-extrabold text-white">#{order.orderNumber}</h4>
                        </div>
                        <div className="text-right">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase block mb-1 ${
                              order.status === 'new'
                                ? 'bg-amber-500/20 text-amber-300'
                                : order.status === 'preparing'
                                ? 'bg-blue-500/20 text-blue-300'
                                : order.status === 'ready'
                                ? 'bg-mintGreen/20 text-mintGreen'
                                : 'bg-white/10 text-white/60'
                            }`}
                          >
                            {order.status}
                          </span>
                          <span className="text-xs font-bold text-mintGreen">₹{order.total}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between mb-3 text-[10px]">
                        <span className={`font-extrabold uppercase tracking-wide ${getOrderPriority(order) === 'urgent' ? 'text-amber-300' : getOrderPriority(order) === 'attention' ? 'text-blue-300' : 'text-white/45'}`}>
                          {getOrderPriority(order) === 'urgent' ? 'Priority · waiting' : getOrderPriority(order) === 'attention' ? 'Watch this order' : 'In queue'}
                        </span>
                        <span className="inline-flex items-center gap-2 text-white/60"><span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" /> {getOrderAge(order)} min</span><span className="text-mintGreen">{getPrepEstimate(order)}</span></span>
                      </div>

                      {/* Payment Status Pill */}
                      <div className="flex items-center justify-between mb-3 px-2 py-1 rounded-lg bg-black/30 border border-white/5 text-[10px]">
                        <span className="text-white/60">Payment:</span>
                        {order.paymentStatus === 'paid' ? (
                          <span className="font-extrabold text-emerald-300">
                            ✓ PAID ({order.paymentMethod?.toUpperCase() || 'CASH'})
                          </span>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <span className="font-extrabold text-amber-300">PENDING</span>
                            <button
                              onClick={() => handleMarkPaid(order._id, 'cash')}
                              className="px-1.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/40 text-mintGreen font-bold text-[9px] transition"
                            >
                              Mark Cash Paid
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="space-y-1.5 text-xs text-white/90 mb-3 max-h-36 overflow-y-auto">
                        {(order.items || []).map((it, idx) => (
                          <div key={idx} className="flex justify-between items-center">
                            <span>
                              <strong>{it.qty}x</strong> {it.name} {it.size ? `(${it.size})` : ''}
                            </span>
                            <span className="text-white/60">₹{it.price * it.qty}</span>
                          </div>
                        ))}
                      </div>

                      {order.note && (
                        <div className="p-2 rounded-xl bg-black/40 border border-white/5 text-[11px] text-amber-200 mb-3">
                          📝 {order.note}
                        </div>
                      )}

                      {/* Print Ticket & Bill Shortcuts */}
                      <div className="flex gap-1.5 mb-3">
                        <button
                          onClick={() => window.open(`/api/orders/${order._id}/print/bill`, '_blank')}
                          className="flex-1 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-white/80 hover:text-white text-[10px] font-semibold flex items-center justify-center gap-1 transition"
                        >
                          <Printer className="w-3 h-3" /> Bill
                        </button>
                        <button
                          onClick={() => window.open(`/api/orders/${order._id}/print/kot`, '_blank')}
                          className="flex-1 min-h-[40px] py-1 rounded-lg bg-white/5 hover:bg-white/15 text-white/80 hover:text-white text-[11px] font-semibold flex items-center justify-center gap-1 transition"
                        >
                          <Printer className="w-3 h-3" /> KOT
                        </button>
                        {order.paymentStatus === 'paid' &&
                          ['owner', 'manager', 'admin'].includes(currentUser?.role) &&
                          Number(order.refundedAmount || 0) < Number(order.total || 0) && (
                            <button
                              onClick={() => {
                                const rem = Math.max(0, Number(order.total) - Number(order.refundedAmount || 0));
                                setRefundAmount(String(rem));
                                setRefundReason('Customer requested refund');
                                setRefundModalOrder(order);
                              }}
                              className="flex-1 min-h-[40px] py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 text-[11px] font-bold flex items-center justify-center gap-1 transition"
                            >
                              <RotateCcw className="w-3 h-3" /> Refund
                            </button>
                          )}
                      </div>

                      {/* Refund Status Indicator */}
                      {(order.refunds || []).length > 0 && (
                        <div className="mb-3 px-2 py-1.5 rounded-lg bg-amber-500/10 border border-amber-400/20 text-[10px] text-amber-200 flex items-center justify-between">
                          <span>Refunded: ₹{order.refundedAmount || 0} ({order.refundStatus})</span>
                          <span className="uppercase font-bold">
                            {order.refunds[order.refunds.length - 1]?.status || 'processed'}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-white/10 flex items-center gap-2">
                      {order.status === 'new' && (
                        <button
                          onClick={() => updateOrderStatus(order._id, 'preparing')}
                          className="flex-1 min-h-[48px] py-2 rounded-xl bg-blue-500 hover:bg-blue-400 text-white text-sm font-extrabold transition active:scale-95"
                        >
                          Start Preparing
                        </button>
                      )}
                      {order.status === 'preparing' && (
                        <button
                          onClick={() => updateOrderStatus(order._id, 'ready')}
                          className="flex-1 min-h-[48px] py-2 rounded-xl bg-mintGreen hover:bg-[#88e7bd] text-[#071a12] text-sm font-extrabold transition active:scale-95"
                        >
                          Mark Ready
                        </button>
                      )}
                      {order.status === 'ready' && (
                        <button
                          onClick={() => updateOrderStatus(order._id, 'served')}
                          className="flex-1 min-h-[48px] py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold transition active:scale-95"
                        >
                          Mark Served
                        </button>
                      )}
                      {['new', 'preparing'].includes(order.status) && (
                        <button
                          onClick={() => updateOrderStatus(order._id, 'rejected')}
                          className="min-w-[48px] min-h-[48px] px-3 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/30 text-coralRed text-sm font-extrabold transition"
                          title="Reject Order"
                          aria-label="Reject Order"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>
            {orders.length === 0 && (
              <div className="mt-4 rounded-2xl border border-dashed border-white/15 bg-white/[.03] px-6 py-12 text-center">
                <UtensilsCrossed className="mx-auto mb-3 h-8 w-8 text-mintGreen/70" />
                <h3 className="text-sm font-extrabold">Kitchen is clear</h3>
                <p className="mt-1 text-xs text-white/50">New customer orders will appear here automatically.</p>
              </div>
            )}
          </div>
        )}

        {/* 2. MENU ITEMS TAB */}
        {activeTab === 'menu' && (
          <div>
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-xl font-extrabold tracking-tight">Menu Items Management</h2>
                <p className="text-xs text-white/60">Create, edit, soft-delete, and toggle sold-out availability</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMenuView(menuView === 'cards' ? 'table' : 'cards')}
                  className="px-3 py-2 rounded-full bg-white/10 text-white/80 text-xs font-bold hover:bg-white/15 transition"
                >
                  {menuView === 'cards' ? 'Table View' : 'Card View'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('kds')}
                  className="px-3 py-2 rounded-full bg-white/10 text-white/80 text-xs font-bold hover:bg-white/15 transition"
                >
                  View Orders
                </button>
                <button
                  onClick={() => {
                  setEditingItem(null);
                  setItemForm({
                    name: '',
                    category: 'coffee',
                    price: '',
                    description: '',
                    emoji: '☕',
                    isVeg: true,
                    isAvailable: true,
                    image: '',
                    imageFile: null
                  });
                  setItemModalOpen(true);
                }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-mintGreen text-[#071a12] text-xs font-bold hover:bg-[#88e7bd] transition shadow-md"
                >
                  <Plus className="w-4 h-4" /> Add New Item
                </button>
              </div>
            </div>

            {menuView === 'cards' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {(menuItems || []).map((item) => (
                  <article key={item._id} className="overflow-hidden rounded-3xl bg-[#0b241a] border border-white/10 shadow-xl">
                    <div className="relative h-40 bg-[#06160f]">
                      {item.image ? (
                        <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-5xl">{item.emoji || '☕'}</div>
                      )}
                      <span className={`absolute top-3 right-3 px-2.5 py-1 rounded-full text-[10px] font-bold ${item.isAvailable ? 'bg-emerald-400 text-[#071a12]' : 'bg-black/70 text-white/60'}`}>
                        {item.isAvailable ? 'Available' : 'Sold Out'}
                      </span>
                    </div>
                    <div className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-extrabold text-white text-base line-clamp-1">{item.name}</h3>
                          <p className="text-[10px] uppercase tracking-wider text-mintGreen mt-1">{item.category}</p>
                        </div>
                        <span className="text-lg font-extrabold text-[#ff7b87] whitespace-nowrap">₹{item.price}</span>
                      </div>
                      <p className="text-xs text-white/60 line-clamp-2 mt-3 min-h-8">{item.description || 'Freshly prepared for your table.'}</p>
                      <div className="flex gap-2 mt-4">
                        <button type="button" onClick={() => toggleItemAvailability(item)} className="flex-1 min-h-9 rounded-full bg-white/10 text-white/80 text-[11px] font-bold hover:bg-white/15">
                          {item.isAvailable ? 'Mark Sold Out' : 'Make Available'}
                        </button>
                        <button type="button" onClick={() => setActiveTab('kds')} className="px-3 min-h-9 rounded-full bg-mintGreen/15 text-mintGreen text-[11px] font-bold hover:bg-mintGreen/25">
                          Orders
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
            <div className="bg-[#0b241a] rounded-3xl border border-white/10 overflow-hidden shadow-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/5 border-b border-white/10 uppercase tracking-wider text-white/50 text-[10px]">
                  <tr>
                    <th className="p-4">Item</th>
                    <th className="p-4">Category</th>
                    <th className="p-4">Base Price</th>
                    <th className="p-4">Diet</th>
                    <th className="p-4">Availability</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-white/80">
                  {(menuItems || []).map((item) => (
                    <tr key={item._id} className={item.isDeleted ? 'opacity-40 bg-black/20' : 'hover:bg-white/[0.02]'}>
                      <td className="p-4 flex items-center gap-3">
                        <img
                          src={item.image}
                          alt={item.name}
                          className="w-10 h-10 rounded-xl object-cover border border-white/10"
                        />
                        <div>
                          <div className="font-bold text-white text-sm">{item.name}</div>
                          <span className="text-[11px] text-white/50 line-clamp-1">{item.description}</span>
                        </div>
                      </td>
                      <td className="p-4 uppercase font-semibold text-white/60">{item.category}</td>
                      <td className="p-4 font-bold text-white">₹{item.price}</td>
                      <td className="p-4">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${item.isVeg ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'}`}>
                          {item.isVeg ? 'VEG' : 'NON-VEG'}
                        </span>
                      </td>
                      <td className="p-4">
                        <button
                          onClick={() => toggleItemAvailability(item)}
                          disabled={item.isDeleted}
                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold transition ${
                            item.isAvailable
                              ? 'bg-mintGreen/20 text-mintGreen hover:bg-mintGreen/30'
                              : 'bg-red-500/20 text-coralRed hover:bg-red-500/30'
                          }`}
                        >
                          {item.isAvailable ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                          <span>{item.isAvailable ? 'Available' : 'Sold Out'}</span>
                        </button>
                      </td>
                      <td className="p-4">
                        {item.isDeleted ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-white/10 text-white/40">
                            SOFT DELETED
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-mintGreen">
                            ACTIVE
                          </span>
                        )}
                      </td>
                      <td className="p-4 text-right space-x-2">
                        {item.isDeleted ? (
                          <button
                            onClick={() => handleRestoreItem(item._id)}
                            className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-xs text-mintGreen font-bold"
                          >
                            Restore
                          </button>
                        ) : (
                          <>
                            <button
                              onClick={() => {
                                setEditingItem(item);
                                setItemForm({
                                  name: item.name,
                                  category: item.category,
                                  price: item.price,
                                  description: item.description,
                                  emoji: item.emoji || '☕',
                                  isVeg: item.isVeg,
                                  isAvailable: item.isAvailable,
                                  image: item.image,
                                  imageFile: null
                                });
                                setItemModalOpen(true);
                              }}
                              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-white/70 hover:text-white"
                              title="Edit Item"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteItem(item._id)}
                              className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400"
                              title="Soft Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
          </div>
        )}

        {/* 3. TABLES & QR CODE GENERATOR TAB */}
        {activeTab === 'tables' && (
          <div>
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-xl font-extrabold tracking-tight">Tables & Print-Ready QR Codes</h2>
                <p className="text-xs text-white/60">
                  Cryptographically signed QR codes (HMAC-SHA256) preventing table spoofing
                </p>
              </div>
              <button
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/10 text-xs font-bold hover:bg-white/20 transition"
              >
                <Printer className="w-4 h-4" /> Print Sheet
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {(tables || []).map((tbl) => (
                <div
                  key={tbl.tableNumber}
                  className="bg-[#0b241a] border border-white/10 rounded-3xl p-5 text-center flex flex-col items-center justify-between shadow-lg"
                >
                  <div className="w-full">
                    <div className="flex justify-between items-center mb-3">
                      <span className="text-xs font-bold text-mintGreen">Table {tbl.tableNumber}</span>
                      {tbl.hasActiveOrder ? (
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-amber-500/20 text-amber-300">
                          {tbl.activeOrdersCount} Open
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-white/5 text-white/40">
                          Vacant
                        </span>
                      )}
                    </div>

                    <div className="bg-white p-3 rounded-2xl shadow-inner mb-3 flex items-center justify-center">
                      <img src={tbl.qrDataUri} alt={`Table ${tbl.tableNumber} QR`} className="w-36 h-36" />
                    </div>

                    <p className="text-[10px] font-mono text-white/40 truncate w-full" title={tbl.sig}>
                      Sig: {tbl.sig.slice(0, 10)}...
                    </p>
                  </div>

                  <div className="w-full pt-3 border-t border-white/10 flex gap-2">
                    <a
                      href={tbl.targetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex-1 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white transition text-center"
                    >
                      Open Link
                    </a>
                    <button
                      onClick={() => setQrModalTable(tbl)}
                      className="px-2.5 py-1.5 rounded-xl bg-mintGreen/20 hover:bg-mintGreen/30 text-mintGreen text-[11px] font-bold"
                    >
                      Enlarge
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 4. SALES REPORTS TAB */}
        {activeTab === 'reports' && reports && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-extrabold tracking-tight">Today's Sales & Analytics</h2>
              <p className="text-xs text-white/60">Live financial metrics and sales performance overview</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-[#0b241a] border border-white/10 rounded-2xl p-5">
                <span className="text-[11px] font-bold text-white/50 uppercase tracking-wider block mb-1">
                  Today's Revenue
                </span>
                <div className="text-2xl font-extrabold text-mintGreen">₹{reports.today.revenue}</div>
                <span className="text-[11px] text-white/60">Tax collected: ₹{reports.today.tax}</span>
              </div>

              <div className="bg-[#0b241a] border border-white/10 rounded-2xl p-5">
                <span className="text-[11px] font-bold text-white/50 uppercase tracking-wider block mb-1">
                  Today's Orders
                </span>
                <div className="text-2xl font-extrabold text-white">{reports.today.ordersCount}</div>
                <span className="text-[11px] text-white/60">{reports.today.completedCount} fulfilled</span>
              </div>

              <div className="bg-[#0b241a] border border-white/10 rounded-2xl p-5">
                <span className="text-[11px] font-bold text-white/50 uppercase tracking-wider block mb-1">
                  Average Order Value
                </span>
                <div className="text-2xl font-extrabold text-white">₹{reports.today.averageOrderValue}</div>
                <span className="text-[11px] text-white/60">Per customer order</span>
              </div>

              <div className="bg-[#0b241a] border border-white/10 rounded-2xl p-5">
                <span className="text-[11px] font-bold text-white/50 uppercase tracking-wider block mb-1">
                  All-Time Revenue
                </span>
                <div className="text-2xl font-extrabold text-white">₹{reports.allTime.revenue}</div>
                <span className="text-[11px] text-white/60">{reports.allTime.ordersCount} total orders</span>
              </div>
            </div>

            <AdminCharts
              reports={reports}
              startDate={reportStartDate}
              endDate={reportEndDate}
              onStartDateChange={setReportStartDate}
              onEndDateChange={setReportEndDate}
              onApplyFilter={fetchReports}
            />

            {/* Top Items Table */}
            <div className="bg-[#0b241a] border border-white/10 rounded-3xl p-6">
              <h3 className="text-base font-bold text-white mb-4">Top 10 Selling Menu Items</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[10px] uppercase text-white/50 border-b border-white/10 pb-2">
                    <tr>
                      <th className="pb-3">Rank</th>
                      <th className="pb-3">Item Name</th>
                      <th className="pb-3">Category</th>
                      <th className="pb-3">Units Sold</th>
                      <th className="pb-3 text-right">Revenue Generated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {(reports?.topItems || []).map((item, idx) => (
                      <tr key={idx} className="hover:bg-white/[0.02]">
                        <td className="py-3 font-bold text-mintGreen">#{idx + 1}</td>
                        <td className="py-3 font-bold text-white">
                          {item.emoji} {item.name}
                        </td>
                        <td className="py-3 uppercase text-white/60">{item.category}</td>
                        <td className="py-3 font-bold text-white">{item.qtySold} units</td>
                        <td className="py-3 text-right font-bold text-mintGreen">₹{item.revenue}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 5. STAFF MANAGEMENT TAB */}
        {activeTab === 'staff' && (
          <div>
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-xl font-extrabold tracking-tight">Staff Accounts Management</h2>
                <p className="text-xs text-white/60">Manage kitchen operators, baristas, and manager credentials</p>
              </div>
              {currentUser.role === 'owner' && (
                <button
                  onClick={() => setNewStaffModal(true)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-mintGreen text-[#071a12] text-xs font-bold hover:bg-[#88e7bd] transition shadow-md"
                >
                  <Plus className="w-4 h-4" /> Add Staff Member
                </button>
              )}
            </div>

            <div className="bg-[#0b241a] rounded-3xl border border-white/10 overflow-hidden shadow-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/5 border-b border-white/10 uppercase tracking-wider text-white/50 text-[10px]">
                  <tr>
                    <th className="p-4">Name</th>
                    <th className="p-4">Email</th>
                    <th className="p-4">Role</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-white/80">
                  {(staffList || []).map((member) => (
                    <tr key={member._id} className="hover:bg-white/[0.02]">
                      <td className="p-4 font-bold text-white">{member.name}</td>
                      <td className="p-4 text-white/60">{member.email}</td>
                      <td className="p-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            member.role === 'owner'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-blue-500/20 text-blue-300'
                          }`}
                        >
                          {member.role}
                        </span>
                      </td>
                      <td className="p-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            member.isLocked
                              ? 'bg-red-500/20 text-coralRed'
                              : 'bg-emerald-500/20 text-mintGreen'
                          }`}
                        >
                          {member.isLocked ? 'LOCKED (Failed Logins)' : 'ACTIVE'}
                        </span>
                      </td>
                      <td className="p-4 text-right">
                        {currentUser.role === 'owner' && member.role !== 'owner' && member._id !== currentUser._id && (
                          <button
                            onClick={() => handleDeleteStaff(member._id)}
                            className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400"
                            title="Remove Staff"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 5b. AUDIT LOGS TAB (Owner Only) */}
        {activeTab === 'audit' && (
          <div className="space-y-4">
            <div>
              <h2 className="text-xl font-extrabold tracking-tight">Security & Financial Audit Logs</h2>
              <p className="text-xs text-white/60">Immutable trail of every payment, refund, menu, and settings action</p>
            </div>
            <div className="bg-[#0b241a] rounded-3xl border border-white/10 overflow-x-auto shadow-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/5 border-b border-white/10 uppercase tracking-wider text-white/50 text-[10px]">
                  <tr>
                    <th className="p-4">Timestamp (IST)</th>
                    <th className="p-4">Actor</th>
                    <th className="p-4">Role</th>
                    <th className="p-4">Action</th>
                    <th className="p-4">Entity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-white/80">
                  {auditLogs.map((log, i) => (
                    <tr key={log._id || i} className="hover:bg-white/[0.02]">
                      <td className="p-4 whitespace-nowrap text-white/60">
                        {new Date(log.createdAt || log.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                      </td>
                      <td className="p-4 font-semibold text-white">{log.userEmail || 'system'}</td>
                      <td className="p-4 uppercase text-[10px] font-bold text-mintGreen">{log.userRole || 'system'}</td>
                      <td className="p-4 font-mono text-[11px]">{log.action}</td>
                      <td className="p-4 text-white/60">{log.entity} ({log.entityId || '-'})</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 6. STORE CONTROLS & SETTINGS TAB */}
        {activeTab === 'settings' && settings && (
          <div className="max-w-2xl bg-[#0b241a] border border-white/10 rounded-3xl p-6 shadow-xl space-y-6">
            <div>
              <h2 className="text-xl font-extrabold tracking-tight">Store Controls & Business Config</h2>
              <p className="text-xs text-white/60">Configure café operations, tax numbers, and emergency pause</p>
            </div>

            <div className="p-4 rounded-2xl bg-black/40 border border-white/10 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-white text-sm">Accepting New Orders</h4>
                <p className="text-xs text-white/50">
                  Toggle off to temporarily freeze customer ordering (e.g. rush hour, kitchen maintenance)
                </p>
              </div>
              <button
                onClick={handleToggleAcceptingOrders}
                className={`px-4 py-2 rounded-full font-bold text-xs transition ${
                  settings.acceptingOrders
                    ? 'bg-mintGreen text-[#071a12] hover:bg-[#88e7bd]'
                    : 'bg-red-500 text-white hover:bg-red-400'
                }`}
              >
                {settings.acceptingOrders ? 'Accepting Orders' : 'Paused (Locked)'}
              </button>
            </div>

            {(currentUser?.role === 'owner' || currentUser?.role === 'admin') ? (
              <div className="p-4 rounded-2xl bg-black/40 border border-white/10 flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-white text-sm">Online Payment Enabled</h4>
                  <p className="text-xs text-white/50">
                    Toggle Razorpay online UPI/card payments. Turn OFF during an on-site pilot to restrict customer checkout to Cash at Counter.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleToggleOnlinePayment}
                  className={`px-4 py-2 rounded-full font-bold text-xs transition ${
                    settings.onlinePaymentEnabled !== false
                      ? 'bg-mintGreen text-[#071a12] hover:bg-[#88e7bd]'
                      : 'bg-amber-500 text-[#071a12] hover:bg-amber-400'
                  }`}
                >
                  {settings.onlinePaymentEnabled !== false ? 'Online UPI Active' : 'Cash-Only (Pilot)'}
                </button>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-2">
                <span className="text-xs font-bold text-mintGreen uppercase tracking-wider block">Staff Role Controls</span>
                <p className="text-xs text-white/70">
                  You are authorized to toggle the master order pause switch above during kitchen rushes.
                  Business details, GSTIN/FSSAI licensing, and payment configurations are restricted to the café owner.
                </p>
              </div>
            )}

            {(currentUser?.role === 'owner' || currentUser?.role === 'admin') && (
            <form onSubmit={handleSaveBusinessSettings} className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <h4 className="text-sm font-bold text-white">Legal & Store Information</h4>
                {settingsSuccess && (
                  <span className="text-xs font-semibold text-mintGreen bg-mintGreen/10 px-2.5 py-1 rounded-full border border-mintGreen/20">
                    ✓ {settingsSuccess}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="text-[11px] font-bold text-white/60 uppercase block mb-1">Café Name</label>
                  <input
                    type="text"
                    required
                    value={settings.cafeName || ''}
                    onChange={(e) => setSettings({ ...settings, cafeName: e.target.value })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white focus:border-mintGreen outline-none"
                    placeholder="Café Emerald"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-white/60 uppercase block mb-1">Tagline / Slogan</label>
                  <input
                    type="text"
                    value={settings.tagline || ''}
                    onChange={(e) => setSettings({ ...settings, tagline: e.target.value })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white focus:border-mintGreen outline-none"
                    placeholder="Artisanal Coffee & Bakery"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-white/60 uppercase block mb-1">GSTIN Number</label>
                  <input
                    type="text"
                    value={settings.gstin || ''}
                    onChange={(e) => setSettings({ ...settings, gstin: e.target.value })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white focus:border-mintGreen outline-none font-mono"
                    placeholder="Enter 15-digit GSTIN"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-white/60 uppercase block mb-1">FSSAI License</label>
                  <input
                    type="text"
                    value={settings.fssai || ''}
                    onChange={(e) => setSettings({ ...settings, fssai: e.target.value })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white focus:border-mintGreen outline-none font-mono"
                    placeholder="Enter 14-digit FSSAI Number"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-white/60 uppercase block mb-1">Contact Phone</label>
                  <input
                    type="text"
                    value={settings.phone || ''}
                    onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white focus:border-mintGreen outline-none"
                    placeholder="+91 98765 43210"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-white/60 uppercase block mb-1">Address / Location</label>
                  <input
                    type="text"
                    value={settings.address || ''}
                    onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white focus:border-mintGreen outline-none"
                    placeholder="Full café physical address"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-white/60 uppercase block mb-1">CGST Rate (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="14"
                    value={settings.cgstRate ?? 2.5}
                    onChange={(e) => setSettings({ ...settings, cgstRate: e.target.value })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white focus:border-mintGreen outline-none"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-white/60 uppercase block mb-1">SGST Rate (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="14"
                    value={settings.sgstRate ?? 2.5}
                    onChange={(e) => setSettings({ ...settings, sgstRate: e.target.value })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white focus:border-mintGreen outline-none"
                  />
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={settingsSaving}
                  className="px-6 py-2.5 rounded-full bg-mintGreen text-[#071a12] font-bold text-xs hover:bg-[#88e7bd] transition disabled:opacity-50"
                >
                  {settingsSaving ? 'Saving...' : 'Save Business Settings'}
                </button>
              </div>
            </form>
            )}
          </div>
        )}
      </main>

      {/* Modal: Item Create / Edit */}
      {itemModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0b241a] border border-white/10 rounded-3xl p-6 w-full max-w-[480px] shadow-2xl">
            <h3 className="text-lg font-extrabold text-white mb-4">
              {editingItem ? 'Edit Menu Item' : 'Add New Menu Item'}
            </h3>

            <form onSubmit={handleSaveItem} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-white/60 uppercase mb-1">Item Name</label>
                <input
                  type="text"
                  required
                  value={itemForm.name}
                  onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                  className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white focus:border-mintGreen outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-white/60 uppercase mb-1">Category</label>
                  <select
                    value={itemForm.category}
                    onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white focus:border-mintGreen outline-none"
                  >
                    <option value="coffee">Coffee</option>
                    <option value="cold">Cold</option>
                    <option value="snacks">Snacks</option>
                    <option value="desserts">Desserts</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-white/60 uppercase mb-1">Base Price (₹)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={itemForm.price}
                    onChange={(e) => setItemForm({ ...itemForm, price: e.target.value })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white focus:border-mintGreen outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-white/60 uppercase mb-1">Description</label>
                <textarea
                  value={itemForm.description}
                  onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })}
                  rows={2}
                  className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white focus:border-mintGreen outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-white/60 uppercase mb-1">
                  Upload Image File (Multer) or Enter Image URL
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setItemForm({ ...itemForm, imageFile: e.target.files[0] })}
                  className="w-full text-xs text-white/60 file:mr-2 file:py-1 file:px-3 file:rounded-xl file:border-0 file:bg-white/10 file:text-white file:text-xs file:font-semibold hover:file:bg-white/20"
                />
                <input
                  type="url"
                  placeholder="Or paste image URL (Unsplash, Cloudinary)..."
                  value={itemForm.image}
                  onChange={(e) => setItemForm({ ...itemForm, image: e.target.value })}
                  className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-1.5 text-white focus:border-mintGreen outline-none mt-1.5"
                />
              </div>

              <div className="flex items-center gap-4 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={itemForm.isVeg}
                    onChange={(e) => setItemForm({ ...itemForm, isVeg: e.target.checked })}
                    className="accent-mintGreen"
                  />
                  <span>Vegetarian</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={itemForm.isAvailable}
                    onChange={(e) => setItemForm({ ...itemForm, isAvailable: e.target.checked })}
                    className="accent-mintGreen"
                  />
                  <span>Available in Stock</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setItemModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/10 text-white hover:bg-white/20 transition font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-mintGreen text-[#071a12] hover:bg-[#88e7bd] transition font-bold"
                >
                  Save Item
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: New Staff Creation */}
      {newStaffModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0b241a] border border-white/10 rounded-3xl p-6 w-full max-w-[420px] shadow-2xl">
            <h3 className="text-lg font-extrabold text-white mb-4">Add Staff Member</h3>
            <form onSubmit={handleCreateStaff} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-white/60 uppercase mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={newStaffForm.name}
                  onChange={(e) => setNewStaffForm({ ...newStaffForm, name: e.target.value })}
                  className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white outline-none focus:border-mintGreen"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-white/60 uppercase mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={newStaffForm.email}
                  onChange={(e) => setNewStaffForm({ ...newStaffForm, email: e.target.value })}
                  className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white outline-none focus:border-mintGreen"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-white/60 uppercase mb-1">Initial Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newStaffForm.password}
                  onChange={(e) => setNewStaffForm({ ...newStaffForm, password: e.target.value })}
                  className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white outline-none focus:border-mintGreen"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-white/60 uppercase mb-1">Role</label>
                <select
                  value={newStaffForm.role}
                  onChange={(e) => setNewStaffForm({ ...newStaffForm, role: e.target.value })}
                  className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white outline-none focus:border-mintGreen"
                >
                  <option value="kitchen">Kitchen (KDS Statuses Only)</option>
                  <option value="cashier">Cashier (Payments & Orders)</option>
                  <option value="manager">Manager (Menu, Reports & Limited Refunds)</option>
                  <option value="staff">Floor Staff (General)</option>
                  <option value="owner">Co-Owner (Full Admin)</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setNewStaffModal(false)}
                  className="px-4 py-2 rounded-xl bg-white/10 text-white font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-mintGreen text-[#071a12] font-bold"
                >
                  Create Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Refund Confirmation */}
      {refundModalOrder && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0b241a] border border-white/15 rounded-3xl p-6 w-full max-w-[420px] shadow-2xl">
            <h3 className="text-lg font-extrabold text-white mb-1">Issue Refund · Order #{refundModalOrder.orderNumber}</h3>
            <p className="text-xs text-white/60 mb-4">
              Paid Total: ₹{refundModalOrder.total} · Already Refunded: ₹{refundModalOrder.refundedAmount || 0}
            </p>
            <form onSubmit={handleConfirmRefund} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-white/60 uppercase mb-1">Refund Amount (INR)</label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  max={Math.max(1, Number(refundModalOrder.total) - Number(refundModalOrder.refundedAmount || 0))}
                  required
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  className="w-full h-11 bg-black/40 border border-white/15 rounded-xl px-3 text-white outline-none focus:border-mintGreen"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-white/60 uppercase mb-1">Reason</label>
                <input
                  type="text"
                  required
                  maxLength={300}
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  className="w-full h-11 bg-black/40 border border-white/15 rounded-xl px-3 text-white outline-none focus:border-mintGreen"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setRefundModalOrder(null)}
                  className="px-4 h-11 rounded-xl bg-white/10 text-white font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={refundLoading}
                  className="px-5 h-11 rounded-xl bg-amber-400 text-[#071a12] font-extrabold disabled:opacity-50"
                >
                  {refundLoading ? 'Processing...' : 'Confirm Refund'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Enlarge Table QR */}
      {qrModalTable && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0b241a] border border-white/10 rounded-3xl p-6 text-center max-w-[360px] shadow-2xl">
            <h3 className="text-xl font-extrabold text-white mb-1">Table {qrModalTable.tableNumber}</h3>
            <p className="text-xs text-mintGreen font-semibold mb-4">Official Café Emerald Table Tent</p>
            <div className="bg-white p-4 rounded-2xl shadow-xl mb-4 flex items-center justify-center">
              <img src={qrModalTable.qrDataUri} alt="QR Code" className="w-56 h-56" />
            </div>
            <div className="text-[11px] text-white/60 mb-4 break-all">
              Scan to order from Table {qrModalTable.tableNumber}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => window.print()}
                className="flex-1 py-2.5 rounded-xl bg-mintGreen text-[#071a12] font-bold text-xs"
              >
                Print Tent
              </button>
              <button
                onClick={() => setQrModalTable(null)}
                className="px-4 py-2.5 rounded-xl bg-white/10 text-white font-bold text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
