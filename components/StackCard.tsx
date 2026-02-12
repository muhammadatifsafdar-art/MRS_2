
import React from 'react';
import { TechComponent } from '../types';

interface StackCardProps {
  tech: TechComponent;
}

const StackCard: React.FC<StackCardProps> = ({ tech }) => {
  return (
    <div className="glass rounded-xl p-6 transition-all hover:scale-[1.02] hover:shadow-2xl hover:shadow-indigo-500/10">
      <div className="flex items-center gap-4 mb-4">
        <div className="w-12 h-12 rounded-lg bg-indigo-500/10 flex items-center justify-center text-2xl text-indigo-400">
          <i className={`fa-solid ${tech.icon || 'fa-layer-group'}`}></i>
        </div>
        <div>
          <span className="text-xs font-bold text-indigo-400 uppercase tracking-tighter">{tech.category}</span>
          <h4 className="text-xl font-bold text-slate-100">{tech.name}</h4>
        </div>
      </div>
      <p className="text-slate-400 text-sm mb-6 leading-relaxed">
        {tech.description}
      </p>
      
      <div className="grid grid-cols-2 gap-4">
        <div>
          <h5 className="text-[10px] font-bold text-green-400 uppercase mb-2">Strengths</h5>
          <ul className="space-y-1">
            {tech.pros.map((pro, idx) => (
              <li key={idx} className="text-[11px] text-slate-300 flex items-start gap-1">
                <i className="fa-solid fa-check mt-0.5 text-green-500/50"></i>
                {pro}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h5 className="text-[10px] font-bold text-red-400 uppercase mb-2">Considerations</h5>
          <ul className="space-y-1">
            {tech.cons.map((con, idx) => (
              <li key={idx} className="text-[11px] text-slate-300 flex items-start gap-1">
                <i className="fa-solid fa-triangle-exclamation mt-0.5 text-red-500/50"></i>
                {con}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};

export default StackCard;
