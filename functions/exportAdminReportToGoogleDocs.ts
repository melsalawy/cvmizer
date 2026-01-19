import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (user?.role !== 'admin') {
      return Response.json({ error: 'Forbidden: Admin access required' }, { status: 403 });
    }

    // Fetch all data
    const [allOptimizations, allResumes, allUsers] = await Promise.all([
      base44.asServiceRole.entities.Optimization.list('-created_date', 1000),
      base44.asServiceRole.entities.Resume.list('-created_date', 1000),
      base44.asServiceRole.entities.User.list('-created_date', 1000)
    ]);

    // Calculate stats
    const totalOptimizations = allOptimizations.length;
    const totalResumes = allResumes.length;
    const totalUsers = new Set(allOptimizations.map(o => o.created_by)).size;
    const avgScore = totalOptimizations ? Math.round(allOptimizations.reduce((acc, o) => acc + (o.combined_score || 0), 0) / totalOptimizations) : 0;
    const excellentRate = totalOptimizations ? Math.round((allOptimizations.filter(o => (o.combined_score || 0) >= 80).length / totalOptimizations) * 100) : 0;

    // Job title distribution
    const jobTitles = {};
    allOptimizations.forEach(opt => {
      if (opt.job_title) {
        jobTitles[opt.job_title] = (jobTitles[opt.job_title] || 0) + 1;
      }
    });
    const topJobs = Object.entries(jobTitles).sort((a, b) => b[1] - a[1]).slice(0, 5);

    // Score distribution
    const scoreRanges = {
      '0-20': allOptimizations.filter(o => o.combined_score < 20).length,
      '20-40': allOptimizations.filter(o => o.combined_score >= 20 && o.combined_score < 40).length,
      '40-60': allOptimizations.filter(o => o.combined_score >= 40 && o.combined_score < 60).length,
      '60-80': allOptimizations.filter(o => o.combined_score >= 60 && o.combined_score < 80).length,
      '80-100': allOptimizations.filter(o => o.combined_score >= 80).length
    };

    // Generate AI market insights
    const jobContext = topJobs.length > 0 ? topJobs.map(([job, count]) => `${job} (${count} optimizations)`).join(', ') : 'resume optimization';
    
    let aiResponse = {
      market_summary: 'The job market continues to evolve with increasing demand for skilled professionals across multiple industries.',
      top_skills: ['Communication', 'Problem Solving', 'Leadership']
    };

    try {
      const llmResult = await base44.integrations.Core.InvokeLLM({
        prompt: `You are a career market analyst. Based on current job market trends and demand, provide a single paragraph summary about the hiring landscape for: ${jobContext}. Focus on market demand, emerging skills, and salary trends. Keep it concise and professional (2-3 sentences).`,
        add_context_from_internet: true,
        response_json_schema: {
          type: 'object',
          properties: {
            market_summary: { type: 'string' },
            top_skills: { type: 'array', items: { type: 'string' } }
          }
        }
      });
      
      if (llmResult?.market_summary) {
        aiResponse = llmResult;
      }
      console.log('AI Response received successfully');
    } catch (error) {
      console.error('AI LLM error (using fallback):', error.message);
    }

    // Get Google Docs access token
    const accessToken = await base44.asServiceRole.connectors.getAccessToken('googledocs');

    // Create Google Doc
    const docResponse = await fetch('https://docs.googleapis.com/v1/documents', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        title: `CVMizer Admin Report - ${new Date().toLocaleDateString()}`
      })
    });

    if (!docResponse.ok) {
      const errorData = await docResponse.text();
      console.error('Google Docs creation error:', docResponse.status, errorData);
      throw new Error(`Failed to create Google Doc: ${docResponse.status} ${errorData}`);
    }

    const docData = await docResponse.json();
    if (!docData.documentId) {
      console.error('No documentId in response:', docData);
      throw new Error('No documentId returned from Google Docs API');
    }
    const documentId = docData.documentId;

    // Build requests array for batch update
    const requests = [];
    let insertIndex = 1;

    // Title
    requests.push({
      insertText: {
        text: `CVMizer Admin Report\n${new Date().toLocaleDateString()}\n\n`,
        location: { index: insertIndex }
      }
    });
    insertIndex += 40;

    // Executive Summary Section
    requests.push({
      insertText: {
        text: 'Executive Summary\n\n',
        location: { index: insertIndex }
      }
    });
    insertIndex += 20;

    // Stats section
    const statsText = `Platform Statistics\n• Total Users: ${totalUsers}\n• Optimizations Completed: ${totalOptimizations}\n• Resumes Uploaded: ${totalResumes}\n• Average Score: ${avgScore}%\n• Elite Performance Rate (80+): ${excellentRate}%\n\n`;
    requests.push({
      insertText: {
        text: statsText,
        location: { index: insertIndex }
      }
    });
    insertIndex += statsText.length;

    // Market Insights
    requests.push({
      insertText: {
        text: 'Market Insights & Trends\n\n',
        location: { index: insertIndex }
      }
    });
    insertIndex += 25;

    requests.push({
      insertText: {
        text: aiResponse.market_summary + '\n\n',
        location: { index: insertIndex }
      }
    });
    insertIndex += aiResponse.market_summary.length + 2;

    // Top Skills
    if (aiResponse.top_skills && aiResponse.top_skills.length > 0) {
      const skillsText = `Top In-Demand Skills\n${aiResponse.top_skills.map(skill => `• ${skill}`).join('\n')}\n\n`;
      requests.push({
        insertText: {
          text: skillsText,
          location: { index: insertIndex }
        }
      });
      insertIndex += skillsText.length;
    }

    // Top Job Titles
    const topJobsText = `Top Job Titles Being Optimized\n${topJobs.map(([job, count]) => `• ${job}: ${count} optimizations`).join('\n')}\n\n`;
    requests.push({
      insertText: {
        text: topJobsText,
        location: { index: insertIndex }
      }
    });
    insertIndex += topJobsText.length;

    // Score Distribution
    const scoreText = `Score Distribution\n${Object.entries(scoreRanges).map(([range, count]) => `• ${range}: ${count} optimizations`).join('\n')}\n\n`;
    requests.push({
      insertText: {
        text: scoreText,
        location: { index: insertIndex }
      }
    });
    insertIndex += scoreText.length;

    // Footer
    requests.push({
      insertText: {
        text: `Report Generated: ${new Date().toLocaleString()}\nCVMizer Analytics Platform`,
        location: { index: insertIndex }
      }
    });

    // Execute batch update
    const updateResponse = await fetch(`https://docs.googleapis.com/v1/documents/${documentId}:batchUpdate`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ requests: requests })
    });

    if (!updateResponse.ok) {
      const errorData = await updateResponse.text();
      console.error('Batch update error:', updateResponse.status, errorData);
      throw new Error(`Failed to update document: ${updateResponse.status} ${errorData}`);
    }

    // Get the document URL
    const documentUrl = `https://docs.google.com/document/d/${documentId}/edit`;

    return Response.json({
      success: true,
      documentUrl,
      documentId
    });
  } catch (error) {
    console.error('Error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});