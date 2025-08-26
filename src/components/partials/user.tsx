import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Link, useLocation } from 'react-router-dom';

export default function UserPartial() {
	const { profile, isAuthenticated, signOut } = useAuth();
	const { pathname } = useLocation();

		if (!isAuthenticated || !profile) {
			if (pathname === '/login') return null; // hide on login page
		return (
			<div className="flex items-center gap-2">
				<Link to="/login">
					<Button variant="outline" size="sm">Log in</Button>
				</Link>
			</div>
		);
	}

	return (
		<div className="flex items-center gap-3">
			{profile.picture && (
				<img src={profile.picture} alt={profile.name ?? 'User avatar'} className="h-8 w-8 rounded-full" />
			)}
			<div className="flex flex-col">
				<span className="text-sm font-medium leading-none">{profile.name ?? profile.email}</span>
				{profile.email && (
					<span className="text-xs text-muted-foreground">{profile.email}</span>
				)}
			</div>
			<Button variant="ghost" size="sm" onClick={signOut}>Log out</Button>
		</div>
	);
}
