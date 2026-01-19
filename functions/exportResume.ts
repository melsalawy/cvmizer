import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { jsPDF } from 'npm:jspdf@2.5.2';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { optimizationId } = await req.json();

    if (!optimizationId) {
      return Response.json({ error: 'optimizationId is required' }, { status: 400 });
    }

    const optimization = await base44.entities.Optimization.get(optimizationId);
    if (!optimization) {
      return Response.json({ error: 'Optimization not found' }, { status: 404 });
    }

    // Create PDF
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    let yPos = 15;

    // Header
    doc.setFontSize(18);
    doc.setTextColor(31, 41, 55);
    doc.text(`${optimization.job_title || 'Optimized Resume'}`, 15, yPos);
    yPos += 8;

    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    if (optimization.job_company) {
      doc.text(`Company: ${optimization.job_company}`, 15, yPos);
      yPos += 5;
    }
    doc.text(`Date: ${new Date(optimization.created_date).toLocaleDateString()}`, 15, yPos);
    yPos += 10;

    // Scores Section
    doc.setFontSize(12);
    doc.setTextColor(79, 70, 229);
    doc.text('HireFit Scores', 15, yPos);
    yPos += 6;

    doc.setFontSize(10);
    doc.setTextColor(31, 41, 55);
    doc.text(`Overall Score: ${optimization.combined_score}/100`, 15, yPos);
    yPos += 5;
    doc.text(`ATS Score: ${optimization.ats_score}/100`, 15, yPos);
    yPos += 5;
    doc.text(`Recruiter Score: ${optimization.recruiter_score}/100`, 15, yPos);
    yPos += 10;

    // Optimized Bullets
    if (optimization.optimized_bullets?.length > 0) {
      doc.setFontSize(12);
      doc.setTextColor(79, 70, 229);
      doc.text('Optimized Achievement Bullets', 15, yPos);
      yPos += 6;

      doc.setFontSize(9);
      doc.setTextColor(31, 41, 55);
      
      optimization.optimized_bullets.forEach((bullet, i) => {
        if (yPos > pageHeight - 30) {
          doc.addPage();
          yPos = 15;
        }

        doc.setFont(undefined, 'bold');
        doc.text(`Bullet ${i + 1}:`, 15, yPos);
        yPos += 4;

        doc.setFont(undefined, 'normal');
        const bulletText = doc.splitTextToSize(bullet.optimized, pageWidth - 30);
        doc.text(bulletText, 15, yPos);
        yPos += bulletText.length * 4 + 2;

        if (bullet.keywords_added?.length > 0) {
          doc.setFont(undefined, 'italic');
          doc.setTextColor(100, 116, 139);
          doc.text(`Keywords: ${bullet.keywords_added.join(', ')}`, 15, yPos);
          doc.setTextColor(31, 41, 55);
          yPos += 4;
        }
        yPos += 3;
      });

      yPos += 5;
    }

    // Interview Prep
    if (optimization.interview_questions?.length > 0) {
      if (yPos > pageHeight - 40) {
        doc.addPage();
        yPos = 15;
      }

      doc.setFontSize(12);
      doc.setTextColor(79, 70, 229);
      doc.text('Interview Preparation', 15, yPos);
      yPos += 6;

      doc.setFontSize(9);
      doc.setTextColor(31, 41, 55);

      optimization.interview_questions.slice(0, 3).forEach((q, i) => {
        if (yPos > pageHeight - 30) {
          doc.addPage();
          yPos = 15;
        }

        doc.setFont(undefined, 'bold');
        const questionText = doc.splitTextToSize(`Q${i + 1}: ${q.question}`, pageWidth - 30);
        doc.text(questionText, 15, yPos);
        yPos += questionText.length * 4;

        doc.setFont(undefined, 'italic');
        doc.setTextColor(100, 116, 139);
        doc.text(`Why: ${q.why_asked}`, 15, yPos);
        yPos += 4;

        doc.setFont(undefined, 'normal');
        doc.setTextColor(31, 41, 55);
        const tipsText = doc.splitTextToSize(`Tips: ${q.answer_tips}`, pageWidth - 30);
        doc.text(tipsText, 15, yPos);
        yPos += tipsText.length * 4 + 5;
      });
    }

    // Get PDF as blob
    const pdfBlob = new Blob([doc.output('blob')], { type: 'application/pdf' });
    const fileName = `optimized-resume-${optimization.job_title || 'resume'}.pdf`;

    const { file_url } = await base44.integrations.Core.UploadFile({ file: pdfBlob });

    // Save to OptimizedResume entity
    const savedResume = await base44.entities.OptimizedResume.create({
      optimization_id: optimizationId,
      resume_file_url: file_url,
      file_format: 'pdf',
      job_title: optimization.job_title,
      company: optimization.job_company,
      scores: {
        combined_score: optimization.combined_score,
        ats_score: optimization.ats_score,
        recruiter_score: optimization.recruiter_score
      }
    });

    // Log activity
    await base44.entities.UserActivity.create({
      activity_type: 'resume_exported',
      optimization_id: optimizationId,
      metadata: {
        format: 'pdf'
      }
    });

    return Response.json({
      success: true,
      file_url,
      saved_resume_id: savedResume.id
    });
  } catch (error) {
    console.error('Export error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});