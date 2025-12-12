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
}

export function ProjectSelector({
    value,
    onValueChange,
    disabled,
    className,
    placeholder = "Select a project",
}: ProjectSelectorProps) {
    const [projects, setProjects] = useState<Project[]>([]);
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => {
        const fetchProjects = async () => {
            try {
                setIsLoading(true);
                // Assuming the API returns { items: Project[] }
                const response = await apiRequest<{ items: Project[] }>('/projects?limit=100');
                if (response && Array.isArray(response.items)) {
                    setProjects(response.items);
                }
            } catch (err) {
                console.error('Failed to fetch projects:', err);
                toast.error('Failed to load projects');
            } finally {
                setIsLoading(false);
            }
        };
        fetchProjects();
    }, []);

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
