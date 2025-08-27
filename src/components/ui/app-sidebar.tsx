import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { Home } from 'lucide-react';
import UserPartial from '@/components/partials/user';

type NavItem = {
  to: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
};

const navItems: NavItem[] = [
  { to: '/', label: 'Home', icon: Home },
];

export function AppSidebar() {
  const { pathname } = useLocation();

  return (
    <aside className="flex h-full w-64 flex-col border-r bg-background">
      <div className="px-4 py-3 border-b">
        <Link to="/" className="font-semibold">Ascents Dialog</Link>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-3">
        <ul className="space-y-1">
          {navItems.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link
                to={to}
                className={cn(
                  'flex items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-muted',
                  pathname === to && 'bg-muted'
                )}
              >
                {Icon ? <Icon className="h-4 w-4" /> : null}
                <span>{label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="border-t p-3">
        <UserPartial />
      </div>
    </aside>
  );
}
