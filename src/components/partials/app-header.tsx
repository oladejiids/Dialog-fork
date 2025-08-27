import React from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Separator } from '@/components/ui/separator'
import { SidebarTrigger } from '@/components/ui/sidebar'

export default function AppHeader() {
  const location = useLocation()
  const segments = location.pathname.split('/').filter(Boolean)
  const st = (location.state || {}) as { videoTitle?: string }
  const toTitleCase = (str: string) =>
    str
      .toLowerCase()
      .split(' ')
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  const crumbs = [
    { label: 'Home', to: '/' },
    ...segments.map((seg, idx) => ({
      label: (() => {
  // On video detail route /projects/:slug/:id, replace the last seg with title
  const isVideoDetail = segments[0] === 'projects' && segments.length === 3
        const isLast = idx === segments.length - 1
        if (isVideoDetail && isLast && st.videoTitle) return st.videoTitle
        return toTitleCase(decodeURIComponent(seg.replace(/[-_]/g, ' ')))
      })(),
      to: '/' + segments.slice(0, idx + 1).join('/'),
    })),
  ]

  return (
    <header className="flex h-16 shrink-0 items-center gap-2">
      <div className="flex items-center gap-2 px-4">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
        <Breadcrumb>
          <BreadcrumbList>
            {crumbs.map((c, i) => (
              <React.Fragment key={c.to}>
                <BreadcrumbItem className={i === 0 ? 'hidden md:block' : undefined}>
                  {i < crumbs.length - 1 ? (
                    <BreadcrumbLink asChild>
                      <Link to={c.to}>{c.label}</Link>
                    </BreadcrumbLink>
                  ) : (
                    <BreadcrumbPage>{c.label}</BreadcrumbPage>
                  )}
                </BreadcrumbItem>
                {i < crumbs.length - 1 && (
                  <BreadcrumbSeparator className={i === 0 ? 'hidden md:block' : undefined} />
                )}
              </React.Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
      </div>
    </header>
  )
}
