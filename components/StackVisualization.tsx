
import React from 'react';
import { Radar, RadarChart, PolarGrid, PolarAngleAxis, ResponsiveContainer, PolarRadiusAxis, Tooltip } from 'recharts';
import { Metric } from '../types';

interface StackVisualizationProps {
  metrics: Metric[];
}

const StackVisualization: React.FC<StackVisualizationProps> = ({ metrics }) => {
  return (
    <div className="w-full h-80 bg-slate-900/50 rounded-2xl p-4 border border-slate-700/50">
      <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-4 text-center">Stack Performance Profile</h3>
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart cx="50%" cy="50%" outerRadius="80%" data={metrics}>
          <PolarGrid stroke="#334155" />
          <PolarAngleAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 12 }} />
          <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
          <Radar
            name="Capability"
            dataKey="value"
            stroke="#6366f1"
            fill="#6366f1"
            fillOpacity={0.6}
          />
          <Tooltip 
            contentStyle={{ backgroundColor: '#1e293b', border: '1px solid #334155', borderRadius: '8px' }}
            itemStyle={{ color: '#f8fafc' }}
          />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
};

export default StackVisualization;
