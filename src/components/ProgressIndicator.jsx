import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Loader2 } from 'lucide-react';

const steps = [
  { id: 'job', label: 'Analyzing Job Description', message: '🎯 Reading between the lines to find what they really need...' },
  { id: 'company', label: 'Researching Company', message: '🏢 Getting the inside scoop on company culture and values...' },
  { id: 'ats', label: 'ATS Optimization', message: '🤖 Making sure ATS systems see your brilliance...' },
  { id: 'keywords', label: 'Keyword Matching', message: '✨ Matching your skills with their needs...' },
  { id: 'bullets', label: 'Crafting Impact Bullets', message: '💡 Turning accomplishments into compelling stories...' },
  { id: 'final', label: 'Validating Results', message: '✅ Final quality check - you\'re going to crush it!' }
];

export default function ProgressIndicator({ currentStep, isComplete }) {
  const currentStepIndex = steps.findIndex(s => s.id === currentStep);

  return (
    <div className="space-y-8">
      {/* Progress Steps */}
      <div className="space-y-4">
        {steps.map((step, index) => {
          const isActive = index <= currentStepIndex;
          const isDone = index < currentStepIndex;

          return (
            <motion.div
              key={step.id}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: index * 0.1 }}
              className={`p-4 rounded-lg transition-all ${
                isActive ? 'bg-purple-50 border-2 border-purple-200' : 'bg-slate-100 border-2 border-slate-200'
              }`}
            >
              <div className="flex items-start gap-4">
                <div className="flex-shrink-0 mt-1">
                  {isDone ? (
                    <CheckCircle2 className="w-6 h-6 text-green-500" />
                  ) : isActive ? (
                    <motion.div animate={{ rotate: 360 }} transition={{ duration: 2, repeat: Infinity }}>
                      <Loader2 className="w-6 h-6 text-purple-600" />
                    </motion.div>
                  ) : (
                    <div className="w-6 h-6 rounded-full bg-slate-300" />
                  )}
                </div>
                <div className="flex-grow">
                  <p className={`font-semibold ${isActive ? 'text-purple-900' : 'text-slate-600'}`}>
                    {step.label}
                  </p>
                  {isActive && (
                    <motion.p
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="text-sm text-purple-700 mt-1"
                    >
                      {step.message}
                    </motion.p>
                  )}
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Completion Message */}
      {isComplete && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="p-6 bg-gradient-to-r from-green-50 to-emerald-50 border-2 border-green-200 rounded-lg text-center"
        >
          <p className="text-lg font-bold text-green-900">
            🎉 Analysis Complete! Your resume is now optimized and ready to impress!
          </p>
        </motion.div>
      )}
    </div>
  );
}