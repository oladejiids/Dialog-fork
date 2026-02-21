import { useState, useCallback, useEffect } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  applyNodeChanges,
  applyEdgeChanges,
  type Node,
  type Edge,
  type OnNodesChange,
  type OnEdgesChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { format, parseISO } from 'date-fns';
import { SessionNode, ActivityGroupNode, VideoNode } from './custom-nodes';
import AnimatedEdge from './animated-edge';
import { type Session } from '@/lib/api/time-tracking';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';

const nodeTypes = {
  session: SessionNode,
  activityGroup: ActivityGroupNode,
  video: VideoNode,
};

const edgeTypes = {
  animated: AnimatedEdge,
};

interface SessionVisualViewProps {
  sessions: Session[];
  onClose: () => void;
}

export default function SessionVisualView({ sessions, onClose }: SessionVisualViewProps) {
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);

  const onNodesChange: OnNodesChange = useCallback(
    (changes) => setNodes((nds) => applyNodeChanges(changes, nds)),
    []
  );

  const onEdgesChange: OnEdgesChange = useCallback(
    (changes) => setEdges((eds) => applyEdgeChanges(changes, eds)),
    []
  );

  useEffect(() => {
    const initialNodes: Node[] = [];
    const initialEdges: Edge[] = [];

    sessions.forEach((session, sessionIdx) => {
      const start = parseISO(session.startTime);
      const end = session.endTime ? parseISO(session.endTime) : (session.status === 'active' ? new Date() : parseISO(session.lastActiveAt));
      const timeLabel = `${format(start, 'h:mm aa')} - ${session.endTime ? format(end, 'h:mm aa') : 'Ongoing'} ${format(start, 'dd MMM. yy')}`;
      
      const sessionYBase = sessionIdx * 800;
      const sessionRootId = `session-${session.id}`;

      // 1. Session Node
      initialNodes.push({
        id: sessionRootId,
        type: 'session',
        position: { x: 50, y: sessionYBase + 350 },
        data: {
          title: `Session ${sessionIdx + 1}`,
          time: timeLabel,
          summary: session.reflection?.textSummary || '',
        },
      });

      // 2. Activity Group Nodes
      const middleX = 400;
      
      // Tasks
      const taskItems = (session.tasks || []).map(t => ({
        idLabel: `${t.projectSlug.toUpperCase()}-${t.taskNumber}`,
        title: t.taskTitle || 'Untitled Task',
        subtext: `Progress: ${t.progress}% → 100%`,
        tag: 'Dialog',
      }));
      
      const tasksGroupId = `group-tasks-${session.id}`;
      initialNodes.push({
        id: tasksGroupId,
        type: 'activityGroup',
        position: { x: middleX, y: sessionYBase + 50 },
        data: { label: 'Tasks', items: taskItems },
      });

      // Collaborators
      const collabItems = (session.reflection?.collaboratorDetails || []).map(c => ({
        title: c.name,
        subtext: 'Collaborator',
        actionLabel: 'View profile',
      }));
      
      const collabsGroupId = `group-collabs-${session.id}`;
      initialNodes.push({
        id: collabsGroupId,
        type: 'activityGroup',
        position: { x: middleX, y: sessionYBase + 350 },
        data: { label: 'Collaborations', items: collabItems },
      });

      // Meetings
      const meetingItems: any[] = [];
      if (session.reflection?.meetingLink) {
          meetingItems.push({
              title: 'Session Meeting',
              subtext: session.reflection.meetingLink,
              actionLabel: 'Join Meeting',
          });
      }
      
      const meetingsGroupId = `group-meetings-${session.id}`;
      initialNodes.push({
        id: meetingsGroupId,
        type: 'activityGroup',
        position: { x: middleX, y: sessionYBase + 650 },
        data: { label: 'Meetings', items: meetingItems },
      });

      // Connections from Session to Groups
      [tasksGroupId, collabsGroupId, meetingsGroupId].forEach(targetId => {
        initialEdges.push({
          id: `e-${sessionRootId}-${targetId}`,
          source: sessionRootId,
          target: targetId,
          type: 'animated',
        });
      });

      // 3. Video Node
      if (session.reflection?.videoId) {
        const videoX = 850;
        const videoNodeId = `video-${session.id}`;
        initialNodes.push({
          id: videoNodeId,
          type: 'video',
          position: { x: videoX, y: sessionYBase + 300 },
          data: {
            title: 'Video update',
            duration: '04:45',
            thumbnail: 'https://images.unsplash.com/photo-1485846234645-a62644f84728?q=80&w=2059&auto=format&fit=crop',
            subtitle: `GW ${timeLabel}`,
            recordingTime: 'recording time',
          },
        });

        // Connections from Groups to Video
        [tasksGroupId, collabsGroupId, meetingsGroupId].forEach(sourceId => {
          initialEdges.push({
            id: `e-${sourceId}-${videoNodeId}`,
            source: sourceId,
            target: videoNodeId,
            type: 'animated',
          });
        });
      }
    });

    setNodes(initialNodes);
    setEdges(initialEdges);
  }, [sessions]);

  return (
    <div className="fixed inset-0 z-[60] bg-[#0a0a0a] flex flex-col">
      <div className="flex items-center justify-between p-4 border-b border-white/5 bg-[#111] shadow-2xl">
        <div className="flex items-center gap-4">
            <h2 className="text-lg font-semibold text-white">Visual Activity View</h2>
            <div className="px-2 py-1 rounded-md bg-[#0BEC341a] border border-[#0BEC3433] text-[#0BEC34] text-[10px] uppercase font-bold tracking-widest">
                {sessions.length} Sessions
            </div>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} className="text-white hover:bg-white/10 rounded-full transition-transform hover:rotate-90">
          <X className="size-6" />
        </Button>
      </div>
      <div className="flex-1 relative">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          fitView
          style={{ background: '#0a0a0a' }}
          colorMode="dark"
        >
          <Background color="#1a1a1a" gap={20} size={1} />
          <Controls className="bg-[#1a1a1a] fill-white border-white/10" />
        </ReactFlow>
      </div>
    </div>
  );
}
