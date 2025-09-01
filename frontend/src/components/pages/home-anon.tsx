import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';

export default function HomeAnon() {
  return (
    <div className="min-h-svh">
      <header className="border-b bg-background">
        <div className="mx-auto max-w-6xl px-4 py-3 flex items-center justify-between">
          <div className="font-semibold">Ascents Dialog</div>
          <Link to="/login">
            <Button>Log in</Button>
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-10 space-y-10">
        <section className="space-y-2">
          <h1 className="text-3xl font-bold">Welcome to Ascents Dialog</h1>
          <p className="text-muted-foreground">A short description of what your app does and why it matters.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-xl font-semibold">Features</h2>
          <ul className="list-disc pl-6 text-muted-foreground space-y-1">
            <li>Beautiful chat experience</li>
            <li>Powerful analytics</li>
            <li>Secure authentication</li>
          </ul>
        </section>
        <section className="space-y-2">
          <h2 className="text-xl font-semibold">Get Started</h2>
          <p className="text-muted-foreground">Click the button above to sign in and start using the app.</p>
        </section>
      </main>
    </div>
  );
}
