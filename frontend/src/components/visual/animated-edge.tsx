import {
  BaseEdge,
  getBezierPath,
  type EdgeProps,
} from '@xyflow/react';

export default function AnimatedEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style = {},
  markerEnd,
}: EdgeProps) {
  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  return (
    <>
      <BaseEdge 
        path={edgePath} 
        markerEnd={markerEnd} 
        style={{
          ...style,
          strokeWidth: 2,
          stroke: '#404040',
        }} 
      />
      {/* Animated Flow Layer */}
      <path
        id={id}
        style={{
          ...style,
          fill: 'none',
          strokeWidth: 4,
          stroke: '#FFFFFF',
          strokeDasharray: '15, 200',
          strokeDashoffset: 0,
          strokeLinecap: 'round',
          opacity: 0.9,
          filter: 'drop-shadow(0 0 6px #FFFFFF)',
        }}
        className="animated-edge-path"
        d={edgePath}
      />
      <style>{`
        .animated-edge-path {
          animation: dash-animation 10s linear infinite;
        }
        @keyframes dash-animation {
          from {
            stroke-dashoffset: 215;
          }
          to {
            stroke-dashoffset: 0;
          }
        }
      `}</style>
    </>
  );
}
