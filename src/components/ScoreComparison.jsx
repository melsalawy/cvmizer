import React from 'react';
import { motion } from 'framer-motion';
import { TrendingUp, Lightbulb } from 'lucide-react';
import ScoreRing from '@/components/ui/ScoreRing';

export default function ScoreComparison({ beforeScore, afterScore, highlights }) {
  const improvement = afterScore - beforeScore;
  const improvementPercent = Math.round((improvement / beforeScore) * 100);

  return (
    <div className="space-y-8">
      {/* Score Comparison */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="grid md:grid-cols-3 gap-8"
      >
        {/* Before Score */}
        <div className="flex flex-col items-center">
          <p className="text-sm font-semibold text-slate-600 mb-4 uppercase">Before</p>
          <ScoreRing score={beforeScore} size={140} color="auto" />
        </div>

        {/* Improvement Arrow */}
        <div className="flex items-center justify-center">
          <motion.div
            initial={{ x: -20, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={{ delay: 0.3 }}
            className="text-center"
          >
            <TrendingUp className="w-12 h-12 text-green-500 mx-auto mb-2" />
            <div className="text-2xl font-bold text-green-600">+{improvement}</div>
            <div className="text-sm text-green-600">({improvementPercent}% better)</div>
          </motion.div>
        </div>

        {/* After Score */}
        <div className="flex flex-col items-center">
          <p className="text-sm font-semibold text-slate-600 mb-4 uppercase">After</p>
          <ScoreRing score={afterScore} size={140} color="auto" delay={0.2} />
        </div>
      </motion.div>

      {/* Highlights of Changes */}
      {highlights && highlights.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
          className="bg-gradient-to-br from-purple-50 to-violet-50 p-6 rounded-lg border border-purple-200"
        >
          <div className="flex items-center gap-2 mb-4">
            <Lightbulb className="w-5 h-5 text-purple-600" />
            <h3 className="font-bold text-slate-900">Key Improvements Made</h3>
          </div>
          <ul className="space-y-3">
            {highlights.map((highlight, index) => (
              <motion.li
                key={index}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.6 + index * 0.1 }}
                className="flex items-start gap-3"
              >
                <span className="text-purple-600 font-bold flex-shrink-0">✓</span>
                <span className="text-slate-700">{highlight}</span>
              </motion.li>
            ))}
          </ul>
        </motion.div>
      )}
    </div>
  );
}