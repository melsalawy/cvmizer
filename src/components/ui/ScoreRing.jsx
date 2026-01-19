import React from 'react';
import { motion } from 'framer-motion';

export default function ScoreRing({ 
  score, 
  maxScore = 100, 
  size = 120, 
  strokeWidth = 8,
  label,
  color = "#4F46E5",
  delay = 0
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const progress = ((score || 0) / maxScore) * circumference;
  
  const getScoreColor = (s) => {
    if (s >= 80) return "#10B981";
    if (s >= 60) return "#F59E0B";
    return "#EF4444";
  };
  
  const finalColor = color === "auto" ? getScoreColor(score) : color;

  return (
    <div className="relative flex flex-col items-center">
      <svg width={size} height={size} className="transform -rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#E5E7EB"
          strokeWidth={strokeWidth}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={finalColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: circumference - progress }}
          transition={{ duration: 1.2, delay, ease: "easeOut" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <motion.span 
          className="text-2xl font-bold text-slate-800"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: delay + 0.5 }}
        >
          {score || 0}
        </motion.span>
      </div>
      {label && (
        <span className="mt-2 text-xs font-medium text-slate-500 uppercase tracking-wider">
          {label}
        </span>
      )}
    </div>
  );
}