import { VideoGallery } from "@/components/partials/video-gallery"

export default function Home() {
  const myLimit = Number(import.meta.env.VITE_HOME_MY_VIDEOS_LIMIT) || 8
  const projectLimit = Number(import.meta.env.VITE_HOME_PROJECT_VIDEOS_LIMIT) || 8
  const myVideos = [
    { id: '1', title: 'Onboarding Walkthrough', duration: '03:21', uploadedBy: 'You', uploadedByAvatar: 'https://i.pravatar.cc/48?u=me1', createdAt: '2025-04-12', views: 1234, comments: 12, shares: 6, projectSlug: 'compass', projectName: 'Compass' },
    { id: '2', title: 'Release Demo v2', duration: '07:05', uploadedBy: 'You', uploadedByAvatar: 'https://i.pravatar.cc/48?u=me2', createdAt: '2025-04-20', views: 892, comments: 4, shares: 3, projectSlug: 'booking', projectName: 'Booking' },
    { id: '3', title: 'Stakeholder Update', duration: '12:42', uploadedBy: 'You', uploadedByAvatar: 'https://i.pravatar.cc/48?u=me3', createdAt: '2025-05-01', views: 2010, comments: 31, shares: 14, projectSlug: 'crypto', projectName: 'Crypto' },
    { id: '4', title: 'Sprint Review 23.16', duration: '09:11', uploadedBy: 'You', uploadedByAvatar: 'https://i.pravatar.cc/48?u=me4', createdAt: '2025-05-08', views: 640, comments: 7, shares: 2, projectSlug: 'compass', projectName: 'Compass' },
    { id: '5', title: 'Design Crit #7', duration: '05:54', uploadedBy: 'You', uploadedByAvatar: 'https://i.pravatar.cc/48?u=me5', createdAt: '2025-05-12', views: 422, comments: 9, shares: 5, projectSlug: 'booking', projectName: 'Booking' },
    { id: '6', title: 'Production Incident RCA', duration: '14:03', uploadedBy: 'You', uploadedByAvatar: 'https://i.pravatar.cc/48?u=me6', createdAt: '2025-05-15', views: 1567, comments: 18, shares: 9, projectSlug: 'crypto', projectName: 'Crypto' },
    { id: '7', title: 'Q2 Planning Highlights', duration: '04:45', uploadedBy: 'You', uploadedByAvatar: 'https://i.pravatar.cc/48?u=me7', createdAt: '2025-05-18', views: 731, comments: 3, shares: 1, projectSlug: 'compass', projectName: 'Compass' },
    { id: '8', title: 'Customer Interview 05', duration: '22:31', uploadedBy: 'You', uploadedByAvatar: 'https://i.pravatar.cc/48?u=me8', createdAt: '2025-05-22', views: 289, comments: 0, shares: 0, projectSlug: 'booking', projectName: 'Booking' },
  ]

  const compassVideos = [
    { id: 'c1', title: 'Compass Sprint Demo', duration: '06:40', uploadedBy: 'Alex Chen', uploadedByAvatar: 'https://i.pravatar.cc/48?img=1', createdAt: '2025-05-02', views: 1500, comments: 23, shares: 12, projectSlug: 'compass' },
    { id: 'c2', title: 'Compass Feature Tour', duration: '09:17', uploadedBy: 'Priya Singh', uploadedByAvatar: 'https://i.pravatar.cc/48?img=4', createdAt: '2025-05-06', views: 876, comments: 11, shares: 6, projectSlug: 'compass' },
    { id: 'c3', title: 'Compass User Test 03', duration: '12:09', uploadedBy: 'Chris Park', uploadedByAvatar: 'https://i.pravatar.cc/48?img=8', createdAt: '2025-05-12', views: 432, comments: 5, shares: 2, projectSlug: 'compass' },
    { id: 'c4', title: 'Compass Metrics Deep Dive', duration: '14:54', uploadedBy: 'Jordan Kim', uploadedByAvatar: 'https://i.pravatar.cc/48?img=9', createdAt: '2025-05-18', views: 1320, comments: 17, shares: 7, projectSlug: 'compass' },
  ]

  const cryptoVideos = [
    { id: 'x1', title: 'Crypto Trading Bot Overview', duration: '05:33', uploadedBy: 'Ravi Kumar', uploadedByAvatar: 'https://i.pravatar.cc/48?img=11', createdAt: '2025-05-03', views: 1987, comments: 45, shares: 20, projectSlug: 'crypto' },
    { id: 'x2', title: 'Crypto Risk Controls', duration: '10:44', uploadedBy: 'Nina Petrova', uploadedByAvatar: 'https://i.pravatar.cc/48?img=12', createdAt: '2025-05-07', views: 742, comments: 8, shares: 5, projectSlug: 'crypto' },
    { id: 'x3', title: 'Crypto Ledger Export', duration: '03:58', uploadedBy: 'Diego Alvarez', uploadedByAvatar: 'https://i.pravatar.cc/48?img=5', createdAt: '2025-05-13', views: 356, comments: 1, shares: 1, projectSlug: 'crypto' },
    { id: 'x4', title: 'Crypto Audit Findings', duration: '18:20', uploadedBy: 'Taylor Brooks', uploadedByAvatar: 'https://i.pravatar.cc/48?img=6', createdAt: '2025-05-19', views: 119, comments: 0, shares: 0, projectSlug: 'crypto' },
  ]

  const bookingVideos = [
    { id: 'b1', title: 'Booking Flow v3', duration: '04:22', uploadedBy: 'Aisha Bello', uploadedByAvatar: 'https://i.pravatar.cc/48?img=10', createdAt: '2025-05-04', views: 902, comments: 12, shares: 4, projectSlug: 'booking' },
    { id: 'b2', title: 'Booking Calendar UX', duration: '07:38', uploadedBy: 'Morgan Lee', uploadedByAvatar: 'https://i.pravatar.cc/48?img=3', createdAt: '2025-05-08', views: 1440, comments: 29, shares: 11, projectSlug: 'booking' },
    { id: 'b3', title: 'Booking Integrations', duration: '11:51', uploadedBy: 'Fatima Noor', uploadedByAvatar: 'https://i.pravatar.cc/48?img=7', createdAt: '2025-05-14', views: 615, comments: 6, shares: 3, projectSlug: 'booking' },
    { id: 'b4', title: 'Booking SLA Review', duration: '09:07', uploadedBy: 'Chris Park', uploadedByAvatar: 'https://i.pravatar.cc/48?img=8', createdAt: '2025-05-20', views: 288, comments: 1, shares: 0, projectSlug: 'booking' },
  ]
  return (
    <>
      <div className="flex flex-1 flex-col gap-4 p-4 pt-0">
  <VideoGallery title="My Videos" items={myVideos} maxItems={myLimit} seeMoreHref="/my" showProjectInsteadOfUploader />
  <VideoGallery title="Compass" items={compassVideos} maxItems={projectLimit} seeMoreHref="/projects/compass" />
  <VideoGallery title="Crypto" items={cryptoVideos} maxItems={projectLimit} seeMoreHref="/projects/crypto" />
  <VideoGallery title="Booking" items={bookingVideos} maxItems={projectLimit} seeMoreHref="/projects/booking" />
      </div>
    </>
  )
}
