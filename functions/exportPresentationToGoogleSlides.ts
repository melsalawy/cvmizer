import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    let user;
    try {
      user = await base44.auth.me();
    } catch (e) {
      console.error('Auth error:', e);
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!user || user.role !== 'admin') {
      return Response.json({ error: 'Forbidden: Admin access required' }, { status: 403 });
    }

    let accessToken;
    try {
      accessToken = await base44.asServiceRole.connectors.getAccessToken('googleslides');
    } catch (e) {
      console.error('Failed to get access token:', e);
      return Response.json({ error: 'Failed to get Google Slides access token' }, { status: 500 });
    }

    let allUsers, allOptimizations, allResumes;
    try {
      [allUsers, allOptimizations, allResumes] = await Promise.all([
        base44.asServiceRole.entities.User.list('-created_date', 1000),
        base44.asServiceRole.entities.Optimization.list('-created_date', 1000),
        base44.asServiceRole.entities.Resume.list('-created_date', 1000)
      ]);
    } catch (e) {
      console.error('Failed to fetch entities:', e);
      throw new Error(`Failed to fetch data: ${e.message}`);
    }

    const totalUsers = allUsers?.length || 0;
    const totalOptimizations = allOptimizations?.length || 0;
    const totalResumes = allResumes?.length || 0;
    const avgScore = totalOptimizations 
      ? Math.round(allOptimizations.reduce((acc, o) => acc + (o.combined_score || 0), 0) / totalOptimizations)
      : 0;
    const excellentRate = totalOptimizations
      ? Math.round((allOptimizations.filter(o => (o.combined_score || 0) >= 80).length / totalOptimizations) * 100)
      : 0;

    console.log('Data loaded - Users:', totalUsers, 'Optimizations:', totalOptimizations, 'Resumes:', totalResumes);

    let createRes;
    try {
      createRes = await fetch('https://slides.googleapis.com/v1/presentations', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          title: `CVMizer Analytics Report - ${new Date().toLocaleDateString()}`
        })
      });
    } catch (e) {
      console.error('Fetch error creating presentation:', e);
      throw new Error(`Network error creating presentation: ${e.message}`);
    }

    if (!createRes.ok) {
      const error = await createRes.text();
      console.error('Presentation creation failed:', error);
      throw new Error(`Failed to create presentation: ${error}`);
    }

    const presentationData = await createRes.json();
    const presentationId = presentationData.presentationId;

    const slidesContent = [
      { title: 'CVMizer Analytics', subtitle: `Platform Performance Report - ${new Date().toLocaleDateString()}` },
      { title: 'Executive Summary', bullets: [`Total Active Users: ${totalUsers}`, `Total Resume Optimizations: ${totalOptimizations}`, `Average Optimization Score: ${avgScore}%`, `Elite Performance Rate (80+): ${excellentRate}%`, `Resumes Processed: ${totalResumes}`] },
      { title: 'Key Performance Indicators', bullets: [`Total Users: ${totalUsers}`, `Optimizations: ${totalOptimizations}`, `Average Score: ${avgScore}%`, `Elite Rate: ${excellentRate}%`] },
      { title: 'Score Distribution Analysis', bullets: ['Resume quality varies across user base', 'Distribution shows improvement opportunities', 'Elite performance (80+): Strong ATS optimization', 'Average scores (40-80): Growth potential'] },
      { title: 'Platform Growth Trends', bullets: ['User acquisition showing consistent growth', 'Optimization volume increasing month-over-month', 'Enhanced resume quality drives better outcomes'] },
      { title: 'Key Insights & Next Steps', bullets: ['Focus on user education for ATS optimization', 'Implement targeted campaigns for low-score resumes', 'Leverage elite performers as case studies'] },
      { title: 'Conclusion', bullets: ['CVMizer platform demonstrating strong adoption', 'User success rates indicate product-market fit', 'Data-driven approach to product improvements'] }
    ];

    const requests = [];
    slidesContent.forEach(() => {
      requests.push({ addSlide: { slideLayoutReference: { predefinedLayout: 'BLANK' } } });
    });

    console.log('Batch update requests:', JSON.stringify(requests, null, 2));

    let batchRes;
    try {
      batchRes = await fetch(`https://slides.googleapis.com/v1/presentations/${presentationId}:batchUpdate`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests })
      });
    } catch (e) {
      console.error('Fetch error in batch update:', e);
      throw new Error(`Failed to send batch update: ${e.message}`);
    }

    if (!batchRes.ok) {
      const error = await batchRes.text();
      console.error('Batch update response error:', error);
      throw new Error(`Failed to create slides: ${error}`);
    }

    let batchData;
    try {
      batchData = await batchRes.json();
    } catch (e) {
      console.error('Failed to parse batch response:', e);
      throw new Error(`Failed to parse batch response: ${e.message}`);
    }

    if (!batchData.replies) {
      console.error('No replies in batch data:', batchData);
      throw new Error('No slide IDs returned from batch update');
    }

    const slideIds = batchData.replies.map((reply) => {
      if (!reply.addSlide || !reply.addSlide.objectId) {
        console.error('Invalid reply structure:', reply);
        throw new Error('Invalid slide creation response');
      }
      return reply.addSlide.objectId;
    });

    const contentRequests = [];
    slideIds.forEach((slideId, idx) => {
      const slide = slidesContent[idx];
      
      contentRequests.push({
        insertText: {
          objectId: slideId,
          text: slide.title,
          insertionIndex: 0
        }
      });

      if (slide.subtitle) {
        contentRequests.push({
          insertText: {
            objectId: slideId,
            text: '\n\n' + slide.subtitle,
            insertionIndex: slide.title.length
          }
        });
      } else if (slide.bullets) {
        const bulletsText = '\n\n' + slide.bullets.map(b => '• ' + b).join('\n');
        contentRequests.push({
          insertText: {
            objectId: slideId,
            text: bulletsText,
            insertionIndex: slide.title.length
          }
        });
      }
    });

    if (contentRequests.length > 0) {
      console.log('Adding content to slides, requests count:', contentRequests.length);
      
      let contentRes;
      try {
        contentRes = await fetch(`https://slides.googleapis.com/v1/presentations/${presentationId}:batchUpdate`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ requests: contentRequests })
        });
      } catch (e) {
        console.error('Fetch error adding content:', e);
        throw new Error(`Failed to add content: ${e.message}`);
      }

      if (!contentRes.ok) {
        const error = await contentRes.text();
        console.error('Content add response error:', error);
        throw new Error(`Failed to add content: ${error}`);
      }

      console.log('Content added successfully');
    }

    return Response.json({
      success: true,
      presentationUrl: `https://docs.google.com/presentation/d/${presentationId}/edit`,
      presentationId,
      slideCount: slideIds.length
    });
  } catch (error) {
    console.error('Error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});