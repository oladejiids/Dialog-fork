import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useEffect } from 'react';
import { 
  Upload, 
  Shield, 
  Sparkles, 
  Link2, 
  Users, 
  Cloud, 
  Zap,
  FileText,
  Lock,
  Workflow
} from 'lucide-react';

export default function HomeAnon() {
  const { search } = useLocation()
  const navigate = useNavigate()

  // Set page title
  useEffect(() => {
    document.title = 'Ascents Dialog - Team Video Management Platform'
  }, [])

  useEffect(() => {
    const sp = new URLSearchParams(search)
    const share = sp.get('share')
    if (share) {
      // Redirect old ?share= format to new /share/:id format
      navigate(`/share/${encodeURIComponent(share)}`, { replace: true })
    }
  }, [search, navigate])

  const features = [
    {
      icon: Upload,
      title: 'Video Management',
      description: 'Upload, process, and organize videos within team projects with automatic thumbnail generation and metadata extraction.'
    },
    {
      icon: Shield,
      title: 'Team-Based Access Control',
      description: 'Secure team workspaces with role-based permissions and granular access controls.'
    },
    {
      icon: Sparkles,
      title: 'AI-Powered Features',
      description: 'Automated caption generation and AI-generated video summaries using OpenAI and Google Cloud.'
    },
    {
      icon: Link2,
      title: 'Smart Sharing',
      description: 'Generate shareable links with QR codes, expiration controls, and password protection.'
    },
    {
      icon: Cloud,
      title: 'Flexible Storage',
      description: 'Support for local storage, Amazon S3, and Google Cloud Storage with multipart uploads.'
    },
    {
      icon: Zap,
      title: 'Real-Time Processing',
      description: 'Background workers for video processing, automatic recovery, and failure detection.'
    }
  ];

  const capabilities = [
    {
      icon: FileText,
      title: 'Automated Captioning',
      items: ['Google Cloud Speech-to-Text', 'OpenAI Whisper', 'Multi-language support', 'WebVTT format']
    },
    {
      icon: Workflow,
      title: 'Video Processing',
      items: ['Thumbnail generation', 'Duration extraction', 'Metadata parsing', 'Failed upload recovery']
    },
    {
      icon: Users,
      title: 'Team Collaboration',
      items: ['Team workspaces', 'Project organization', 'Email invitations', 'Role-based access']
    },
    {
      icon: Lock,
      title: 'Security & Performance',
      items: ['Passkey authentication', 'Team isolation', 'In-memory caching', 'Signed URLs']
    }
  ];

  return (
    <div className="min-h-svh bg-gradient-to-b from-background to-muted/20">
      {/* Header */}
      <header className="border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 sticky top-0 z-50">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img src="/assets/favicon.png" alt="Ascents Dialog" className="h-6 w-6" />
            <span className="font-bold text-xl">Ascents Dialog</span>
          </div>
          <Link to="/login">
            <Button size="lg">Log in</Button>
          </Link>
        </div>
      </header>

      <main>
        {/* Hero Section */}
        <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-20 lg:py-32">
          <div className="text-center space-y-8">
            <div className="space-y-4">
              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight">
                A Modern Video Collaboration
                <br />
                <span className="bg-gradient-to-r from-primary to-primary/60 bg-clip-text text-transparent">
                  Platform for Teams
                </span>
              </h1>
              <p className="text-xl text-muted-foreground max-w-3xl mx-auto">
                Upload, process, and collaborate on videos with AI-powered features, 
                secure sharing, and flexible storage options.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
              <Link to="/login">
                <Button size="lg" className="text-lg px-8 py-6">
                  Get Started
                </Button>
              </Link>
              <a href="https://github.com/IDS-Company/Ascents-Dialog" target="_blank" rel="noopener noreferrer">
                <Button size="lg" variant="outline" className="text-lg px-8 py-6">
                  View on GitHub
                </Button>
              </a>
            </div>
          </div>
        </section>

        {/* Features Grid */}
        <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-20">
          <div className="text-center space-y-4 mb-12">
            <h2 className="text-3xl sm:text-4xl font-bold">Key Features</h2>
            <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
              Everything you need to manage and collaborate on video content
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {features.map((feature) => (
              <Card key={feature.title} className="transition-all hover:shadow-lg hover:-translate-y-1">
                <CardHeader>
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-primary/10">
                      <feature.icon className="h-6 w-6 text-primary" />
                    </div>
                    <CardTitle>{feature.title}</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  <CardDescription className="text-base">
                    {feature.description}
                  </CardDescription>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Capabilities Section */}
        <section className="bg-muted/50 py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="text-center space-y-4 mb-12">
              <h2 className="text-3xl sm:text-4xl font-bold">Powerful Capabilities</h2>
              <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
                Built with modern technologies and best practices
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              {capabilities.map((capability) => (
                <Card key={capability.title}>
                  <CardHeader>
                    <div className="flex flex-col gap-3">
                      <div className="p-2 rounded-lg bg-primary/10 w-fit">
                        <capability.icon className="h-5 w-5 text-primary" />
                      </div>
                      <CardTitle className="text-lg">{capability.title}</CardTitle>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <ul className="space-y-2">
                      {capability.items.map((item) => (
                        <li key={item} className="flex items-start gap-2 text-sm text-muted-foreground">
                          <span className="text-primary mt-0.5">•</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Tech Stack Section */}
        <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-20">
          <div className="text-center space-y-4 mb-12">
            <h2 className="text-3xl sm:text-4xl font-bold">Built with Modern Technology</h2>
            <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
              Leveraging industry-leading tools and frameworks
            </p>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8 items-center justify-items-center">
            <div className="text-center space-y-2">
              <div className="text-4xl font-bold text-primary">Go</div>
              <p className="text-sm text-muted-foreground">Backend</p>
            </div>
            <div className="text-center space-y-2">
              <div className="text-4xl font-bold text-primary">React</div>
              <p className="text-sm text-muted-foreground">Frontend</p>
            </div>
            <div className="text-center space-y-2">
              <div className="text-4xl font-bold text-primary">PostgreSQL</div>
              <p className="text-sm text-muted-foreground">Database</p>
            </div>
            <div className="text-center space-y-2">
              <div className="text-4xl font-bold text-primary">AI</div>
              <p className="text-sm text-muted-foreground">OpenAI & Google</p>
            </div>
          </div>
        </section>

        {/* CTA Section */}
        <section className="bg-primary/5 border-y">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-20">
            <div className="text-center space-y-6">
              <h2 className="text-3xl sm:text-4xl font-bold">Ready to Get Started?</h2>
              <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
                Join teams already using Ascents Dialog to streamline their video collaboration workflow.
              </p>
              <Link to="/login">
                <Button size="lg" className="text-lg px-8 py-6">
                  Start Collaborating Today
                </Button>
              </Link>
            </div>
          </div>
        </section>

        {/* Footer */}
        <footer className="border-t bg-background">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
            <div className="flex flex-col md:flex-row justify-between items-center gap-4">
              <div className="flex items-center gap-2">
                <img src="/assets/favicon.png" alt="Ascents Dialog" className="h-5 w-5" />
                <span className="font-semibold">Ascents Dialog</span>
              </div>
              <div className="flex gap-6 text-sm text-muted-foreground">
                <a href="https://github.com/IDS-Company/Ascents-Dialog" target="_blank" rel="noopener noreferrer" className="hover:text-foreground transition-colors">
                  GitHub
                </a>
                <a href="https://github.com/IDS-Company/Ascents-Dialog/issues" target="_blank" rel="noopener noreferrer" className="hover:text-foreground transition-colors">
                  Support
                </a>
                <Link to="/login" className="hover:text-foreground transition-colors">
                  Log in
                </Link>
              </div>
              <p className="text-sm text-muted-foreground">
                Built with ❤️ by the IDS Company team
              </p>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
