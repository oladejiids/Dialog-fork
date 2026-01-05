import { useState, useEffect } from 'react';
import { apiRequest } from '@/lib/api';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';

interface Project {
    slug: string;
    name: string;
}

interface ProjectSelectorProps {
    value?: string;
    onValueChange: (value: string) => void;
    disabled?: boolean;
    className?: string;
    placeholder?: string;
    /**
     * If true, only shows projects the user has access to (uses /me/projects).
     * If false, shows all projects in the team (uses /projects).
     * @default true - safer default to prevent access errors
     */
    filterToAccessible?: boolean;
}

export function ProjectSelector({
    value,
    onValueChange,
    disabled,
    className,
    placeholder = "Select a project",
    filterToAccessible = true,
}: ProjectSelectorProps) {
    const [projects, setProjects] = useState<Project[]>([]);
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => {
        const fetchProjects = async () => {
            try {
                setIsLoading(true);
                
                if (filterToAccessible) {
                    // Use /me/projects to only get projects user has access to
                    const response = await apiRequest<Project[]>('/me/projects');
                    if (response && Array.isArray(response)) {
                        setProjects(response);
                    }
                } else {
                    // Use /projects to get all projects in the team
                    const response = await apiRequest<{ items: Project[] }>('/projects?limit=100');
                    if (response && Array.isArray(response.items)) {
                        setProjects(response.items);
                    }
                }
            } catch (err) {
                console.error('Failed to fetch projects:', err);
                toast.error('Failed to load projects');
            } finally {
                setIsLoading(false);
            }
        };
        fetchProjects();
    }, [filterToAccessible]);

    return (
        <Select value={value} onValueChange={onValueChange} disabled={isLoading || disabled}>
            <SelectTrigger className={className}>
                <SelectValue placeholder={isLoading ? "Loading projects..." : placeholder} />
            </SelectTrigger>
            <SelectContent>
                {projects.map((p) => (
                    <SelectItem key={p.slug} value={p.slug}>
                        {p.name}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
