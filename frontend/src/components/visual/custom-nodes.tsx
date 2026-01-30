import { memo } from 'react';
import { Handle, Position } from '@xyflow/react';
import { ChevronRight } from 'lucide-react';

export const SessionNode = memo(({ data }: any) => {
  return (
    <div className="bg-[#5e5e5e] border border-white/10 rounded-2xl p-4 min-w-[220px] shadow-2xl relative">
      <div className="space-y-1">
        <h3 className="text-[#FAFAFA] text-lg font-semibold">{data.title}</h3>
        <p className="text-[#A3A3A3] text-xs">{data.time}</p>
      </div>
      {data.summary && (
        <div className="mt-4 text-[#E5E5E5] text-xs leading-relaxed max-w-[200px]">
          {data.summary}
        </div>
      )}
      <Handle type="source" position={Position.Right} className="w-3 h-3 bg-white !border-none shadow-[0_0_10px_#FFFFFF]" />
    </div>
  );
});

export const ActivityGroupNode = memo(({ data }: any) => {
  return (
    <div className="bg-[#5e5e5e] border border-white/10 rounded-2xl shadow-xl relative min-w-[240px] overflow-hidden">
      <div className="bg-[#5e5e5e] p-3 border-b border-white/5">
        <h3 className="text-[#FAFAFA] text-sm font-semibold">{data.label}</h3>
      </div>
      <div className="bg-[#4a4a4a]">
        {data.items.length > 0 ? (
          data.items.map((item: any, idx: number) => (
            <div 
              key={idx} 
              className="p-3 border-b border-white/5 last:border-b-0 flex items-center justify-between group cursor-pointer hover:bg-[#525252] transition-colors"
            >
              <div className="flex flex-col gap-1 min-w-0">
                <div className="flex items-center gap-2">
                  {item.idLabel && <span className="text-[10px] font-bold text-[#a5a5c7] shrink-0">{item.idLabel}</span>}
                  <span className="text-xs text-[#FAFAFA] font-medium truncate">{item.title}</span>
                </div>
                {item.subtext && <p className="text-[10px] text-[#A3A3A3]">{item.subtext}</p>}
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0 ml-2">
                {item.tag && <span className="bg-[#171717] text-white text-[9px] px-1.5 py-0.5 rounded-md font-semibold">{item.tag}</span>}
                <div className="flex items-center gap-1 text-[9px] text-[#0ea5e9]">
                  <span>{item.actionLabel || 'View task'}</span>
                  <ChevronRight className="size-3" />
                </div>
              </div>
            </div>
          ))
        ) : (
          <div className="p-4 text-center text-xs text-[#A3A3A3] italic">
            No {data.label.toLowerCase()} recorded
          </div>
        )}
      </div>
      <Handle type="target" position={Position.Left} className="w-3 h-3 bg-white !border-none shadow-[0_0_10px_#FFFFFF]" />
      <Handle type="source" position={Position.Right} className="w-3 h-3 bg-white !border-none shadow-[0_0_10px_#FFFFFF]" />
    </div>
  );
});

export const VideoNode = memo(({ data }: any) => {
  return (
    <div className="bg-[#5e5e5e] border border-white/10 rounded-2xl p-4 w-[330px] h-[270px] shadow-2xl relative flex flex-col gap-3">
      <h3 className="text-[#FAFAFA] text-base font-semibold">{data.title}</h3>
      <div className="relative flex-1 rounded-xl overflow-hidden bg-black/60 group border border-white/10 shadow-inner">
        {data.thumbnail ? (
           <img src={data.thumbnail} alt="Video update" className="w-full h-full object-cover opacity-80" />
        ) : (
           <div className="w-full h-full flex items-center justify-center bg-[#222]">
             <span className="text-white/20 text-xs italic text-center px-4">Loading preview...</span>
           </div>
        )}
        <div className="absolute inset-0 flex items-center justify-center">
            <div className="size-12 rounded-full bg-white/10 border border-white/20 flex items-center justify-center backdrop-blur-sm group-hover:bg-white/20 transition-colors">
              <span className="text-white text-2xl font-bold ml-1">1</span>
            </div>
        </div>
        <div className="absolute bottom-2 right-2 bg-black/60 px-1.5 py-0.5 rounded text-[10px] text-white font-mono">
            {data.duration || '04:45'}
        </div>
      </div>
      <div className="space-y-1">
        <p className="text-[#FAFAFA] text-xs font-medium truncate">{data.subtitle}</p>
        <p className="text-[#A3A3A3] text-[10px] uppercase tracking-wider font-semibold opacity-60">{data.recordingTime || 'recording time'}</p>
      </div>
      <Handle type="target" position={Position.Left} className="w-3 h-3 bg-white !border-none shadow-[0_0_10px_#FFFFFF]" />
    </div>
  );
});
