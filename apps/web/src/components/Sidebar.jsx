'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  ClipboardList,
  CheckCircle2,
  Truck,
  Receipt,
  ShoppingCart,
  DollarSign,
  Wallet,
  Users,
  ShieldCheck,
  LogOut,
  Boxes,
  QrCode,
  TrendingUp,
  Trash2,
  X,
  ChevronLeft,
  Landmark,
  ClipboardCheck,
  PackagePlus,
  BookOpen,
  Clock3,
  FileBarChart,
  FileSpreadsheet,
  Scale,
  BookOpenCheck
} from 'lucide-react';
import { clearStoredAuth, getStoredUser } from '../lib/api';
import { useEffect, useState } from 'react';
import { useSidebar } from '../context/SidebarContext';

const navigation = [
  {
    name: 'Dashboard',
    href: '/',
    icon: LayoutDashboard,
    roles: ['admin', 'management', 'purchasing', 'receiver', 'accounting', 'leader', 'staff']
  },
  {
    name: 'Marketlist',
    href: '/marketlists',
    icon: ClipboardList,
    roles: ['admin', 'management', 'purchasing', 'receiver', 'accounting', 'leader', 'staff']
  },
  {
    name: 'Approval Marketlist',
    href: '/approvals',
    icon: CheckCircle2,
    roles: ['admin', 'management', 'leader'],
    badge: 'Leader'
  },
  {
    name: 'Master Produk & Bahan',
    href: '/products',
    icon: Boxes,
    roles: ['admin', 'management', 'purchasing', 'leader', 'staff']
  },
  {
    name: 'Konversi Bahan Baku',
    href: '/conversions',
    icon: Scale,
    roles: ['admin', 'management', 'purchasing', 'leader']
  },
  {
    name: 'Harga Terbaru & Tren',
    href: '/prices',
    icon: TrendingUp,
    roles: ['admin', 'management', 'purchasing', 'accounting', 'leader', 'staff', 'receiver']
  },
  {
    name: 'Waste',
    href: '/waste',
    icon: Trash2,
    roles: ['admin', 'management', 'purchasing', 'receiver', 'leader', 'staff', 'accounting']
  },
  {
    name: 'Rekonsiliasi Inventori',
    href: '/inventory',
    icon: ClipboardCheck,
    roles: ['admin', 'management', 'purchasing', 'accounting', 'leader', 'receiver', 'staff']
  },
  {
    name: 'Prep Stock & QR',
    href: '/prep-stock',
    icon: QrCode,
    roles: ['admin', 'management']
  },
  {
    name: 'Stok Mandiri & Stock Opname',
    href: '/inventory/standalone-stock',
    icon: PackagePlus,
    roles: ['admin', 'management', 'purchasing', 'accounting', 'leader', 'receiver', 'staff']
  },
  {
    name: 'Stock Opname',
    href: '/inventory/stock-opname',
    icon: FileSpreadsheet,
    roles: ['admin', 'management', 'purchasing', 'accounting', 'leader', 'receiver']
  },
  {
    name: 'Selisih Stok & Kerugian',
    href: '/inventory/stock-variance',
    icon: FileBarChart,
    roles: ['admin', 'management', 'accounting', 'leader']
  },
  {
    name: 'Resep Produk',
    href: '/recipes',
    icon: BookOpen,
    roles: ['admin', 'management', 'leader']
  },
  {
    name: 'Surat Jalan / Receiving',
    href: '/receiving',
    icon: Truck,
    roles: ['admin', 'management', 'receiver', 'purchasing', 'leader', 'staff']
  },
  {
    name: 'Transaksi Pembelian',
    href: '/transactions',
    icon: ShoppingCart,
    roles: ['admin', 'management', 'purchasing', 'accounting']
  },
  {
    name: 'Arus Kas & Bank',
    href: '/cash-flow',
    icon: Landmark,
    roles: ['admin', 'management', 'accounting', 'purchasing', 'leader']
  },
  {
    name: 'Laporan Arus Kas',
    href: '/cash-flow-report',
    icon: FileBarChart,
    roles: ['admin', 'management', 'accounting', 'purchasing', 'leader']
  },
  {
    name: 'Perencanaan Hutang',
    href: '/debt-planning',
    icon: Clock3,
    roles: ['admin', 'management', 'accounting', 'purchasing']
  },
  {
    name: 'Kelola Overhead',
    href: '/overhead',
    icon: Wallet,
    roles: ['admin', 'management', 'accounting']
  },
  {
    name: 'Invoices',
    href: '/invoices',
    icon: Receipt,
    roles: ['admin', 'management', 'accounting']
  },
  {
    name: 'Laba Rugi (OAuth 2)',
    href: '/laba-rugi',
    icon: DollarSign,
    roles: ['admin', 'management', 'accounting'],
    highlight: true
  },
  {
    name: 'Laporan Keuangan SAK EMKM',
    href: '/financial-statements',
    icon: BookOpenCheck,
    roles: ['admin', 'management', 'accounting']
  },
  {
    name: 'Manajemen User & RBAC',
    href: '/users',
    icon: Users,
    roles: ['admin'],
    adminOnly: true
  }
];

export default function Sidebar() {
  const pathname = usePathname();
  const [user, setUser] = useState(null);
  const { isOpenMobile, closeMobileSidebar, isCollapsedDesktop, toggleDesktopSidebar } = useSidebar();

  useEffect(() => {
    setUser(getStoredUser());
  }, []);

  if (pathname === '/login') {
    return null;
  }

  const handleLogout = () => {
    clearStoredAuth();
    window.location.href = '/login';
  };

  const filteredNavigation = navigation.filter((item) => {
    if (!item.roles) return true;
    if (!user || !user.role) return true;
    return item.roles.includes(user.role);
  });

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isOpenMobile && (
        <div
          onClick={closeMobileSidebar}
          className="fixed inset-0 bg-black/60 backdrop-blur-xs z-40 lg:hidden animate-fade-in"
          aria-hidden="true"
        />
      )}

      {/* Sidebar Aside */}
      <aside
        className={`bg-slate-900 text-white min-h-screen flex flex-col border-r border-slate-800 z-50 transition-all duration-300 ${
          // Mobile: drawer floating overlay
          isOpenMobile
            ? 'fixed inset-y-0 left-0 w-72 translate-x-0 shadow-2xl'
            : 'fixed inset-y-0 left-0 w-72 -translate-x-full lg:translate-x-0 lg:static'
        } ${
          // Desktop: collapse to completely hidden if user toggled hide
          isCollapsedDesktop ? 'lg:hidden' : 'lg:w-64'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 flex items-center justify-between px-6 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-500 flex items-center justify-center font-bold text-white shadow-md shadow-emerald-500/20">
              BJ
            </div>
            <div>
              <h1 className="font-bold text-base tracking-tight text-white leading-tight">Baraja Store</h1>
              <p className="text-[11px] text-slate-400 font-medium">Purchasing System</p>
            </div>
          </div>

          {/* Close button on mobile */}
          <button
            type="button"
            onClick={closeMobileSidebar}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            title="Tutup Menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation links with RBAC filtering */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {filteredNavigation.map((item) => {
            const isActive = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.name}
                href={item.href}
                onClick={closeMobileSidebar}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-emerald-600 text-white font-semibold shadow-sm'
                    : item.highlight
                    ? 'text-emerald-400 hover:bg-slate-800/80 hover:text-emerald-300'
                    : item.adminOnly
                    ? 'text-amber-300 hover:bg-amber-950/30 hover:text-amber-200'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.name}</span>
                {item.highlight && (
                  <span className="ml-auto text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded font-bold uppercase tracking-wider">
                    Live
                  </span>
                )}
                {item.adminOnly && (
                  <span className="ml-auto text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded font-bold uppercase tracking-wider">
                    RBAC
                  </span>
                )}
                {item.badge && !item.adminOnly && !item.highlight && (
                  <span className="ml-auto text-[10px] bg-blue-500/20 text-blue-300 border border-blue-500/30 px-1.5 py-0.5 rounded font-bold uppercase tracking-wider">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* User Session Footer */}
        <div className="p-3.5 border-t border-slate-800 shrink-0 space-y-2">
          <Link
            href="/profile"
            onClick={closeMobileSidebar}
            className="flex items-center gap-3 p-2 rounded-xl hover:bg-slate-800 transition-colors group cursor-pointer"
            title="Buka Pengaturan Profil & Ubah Password"
          >
            <div className="w-8 h-8 rounded-full bg-emerald-600 group-hover:bg-emerald-500 flex items-center justify-center text-xs font-bold text-white shadow-xs transition-colors">
              {user?.name ? user.name[0].toUpperCase() : 'U'}
            </div>
            <div className="overflow-hidden flex-1 min-w-0">
              <p className="text-xs font-semibold text-slate-200 truncate group-hover:text-white">{user?.name || 'Staff User'}</p>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-emerald-400 uppercase font-bold tracking-wider">
                  {user?.role || 'Guest'}
                </span>
                {user?.role === 'admin' && (
                  <ShieldCheck className="w-3 h-3 text-amber-400 inline" />
                )}
              </div>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            <Link
              href="/profile"
              onClick={closeMobileSidebar}
              className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700/80 rounded-lg transition-colors font-medium"
            >
              <span>Ubah Password / Profil</span>
            </Link>

            <button
              onClick={handleLogout}
              className="flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] text-rose-400 hover:text-rose-300 hover:bg-rose-950/30 border border-slate-800 rounded-lg transition-colors font-medium"
              title="Keluar Akun"
            >
              <LogOut className="w-3 h-3" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
