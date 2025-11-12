import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { apiUrl } from '@/lib/api'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Card, CardContent } from '@/components/ui/card'
import { useAuth } from '@/context/AuthContext'

type TeamMember = {
  userId: string
  email: string
  name: string
  role: string
  avatarUrl: string
}

export default function UsersPage() {
  const [users, setUsers] = useState<TeamMember[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()
  const { profile } = useAuth()

  useEffect(() => {
    document.title = 'Users - Ascents Dialog'
  }, [])

  useEffect(() => {
    const fetchUsers = async () => {
      if (!profile?.team?.id) {
        setLoading(false)
        return
      }

      setLoading(true)
      setError(null)

      try {
        const response = await fetch(apiUrl(`teams/${profile.team.id}/members`), {
          credentials: 'include',
        })

        if (!response.ok) {
          throw new Error('Failed to fetch team members')
        }

        const data: TeamMember[] = await response.json()
        setUsers(data)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load users')
      } finally {
        setLoading(false)
      }
    }

    fetchUsers()
  }, [profile?.team?.id])

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="text-muted-foreground">Loading users...</div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="text-destructive">Error: {error}</div>
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-4">
      <div className="flex items-center justify-between">
        <div className="text-base font-medium">Users <span className="text-muted-foreground">({users.length})</span></div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        {users.map((user) => (
          <Card
            key={user.userId}
            className="cursor-pointer hover:shadow-md transition-shadow"
            onClick={() => navigate(`/users/${user.userId}`)}
          >
            <CardContent className="flex flex-col items-center justify-center p-6 gap-3">
              <Avatar className="h-20 w-20">
                <AvatarImage src={user.avatarUrl} alt={user.name} />
                <AvatarFallback className="text-2xl">
                  {user.name ? user.name.charAt(0).toUpperCase() : 'U'}
                </AvatarFallback>
              </Avatar>
              <div className="text-center">
                <h3 className="font-semibold">{user.name}</h3>
                <p className="text-xs text-muted-foreground mt-1 capitalize">{user.role}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {users.length === 0 && !loading && (
        <div className="flex items-center justify-center py-12">
          <p className="text-muted-foreground">No users found in this team.</p>
        </div>
      )}
    </div>
  )
}
