import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { optimizationId } = await req.json();

    if (!optimizationId) {
      return Response.json({ error: 'optimizationId required' }, { status: 400 });
    }

    // Get optimization with interview questions
    const optimizations = await base44.entities.Optimization.filter({ id: optimizationId });
    const optimization = optimizations[0];

    if (!optimization) {
      return Response.json({ error: 'Optimization not found' }, { status: 404 });
    }

    // Generate PDF with jsPDF
    const jsPDFModule = await import('npm:jspdf@2.5.1');
    const { jsPDF } = jsPDFModule;
    const doc = new jsPDF();

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 15;
    const contentWidth = pageWidth - 2 * margin;
    let yPosition = margin;

    // Title
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(51, 65, 153); // Professional blue
    doc.text('Interview Preparation Guide', margin, yPosition);
    yPosition += 8;

    // Job info
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(60, 60, 60);
    doc.text(`Position: ${optimization.job_title}`, margin, yPosition);
    yPosition += 5;
    doc.text(`Company: ${optimization.company_name}`, margin, yPosition);
    yPosition += 8;

    // Separator
    doc.setDrawColor(100, 100, 100);
    doc.setLineWidth(0.5);
    doc.line(margin, yPosition, pageWidth - margin, yPosition);
    yPosition += 8;

    // Interview questions with STAR method
    if (optimization.interview_questions && Array.isArray(optimization.interview_questions)) {
      optimization.interview_questions.forEach((q, idx) => {
        // Check if we need a new page
        if (yPosition > pageHeight - 30) {
          doc.addPage();
          yPosition = margin;
        }

        // Question number and text
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(0, 0, 0);
        const qText = `Q${idx + 1}: ${q.question || ''}`;
        const qLines = doc.splitTextToSize(qText, contentWidth);
        qLines.forEach(line => {
          doc.text(line, margin, yPosition);
          yPosition += 4;
        });

        yPosition += 2;

        // Why this question is asked
        if (q.why_asked) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9);
          doc.setTextColor(80, 80, 80);
          doc.text('Why they ask:', margin, yPosition);
          yPosition += 3;
          
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9);
          doc.setTextColor(60, 60, 60);
          const whyLines = doc.splitTextToSize(q.why_asked, contentWidth - 10);
          whyLines.forEach(line => {
            doc.text(line, margin + 5, yPosition);
            yPosition += 3.5;
          });
          yPosition += 1;
        }

        // STAR method tips
        if (q.star_tips) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9);
          doc.setTextColor(80, 80, 80);
          doc.text('STAR Method Tips:', margin, yPosition);
          yPosition += 3;
          
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9);
          doc.setTextColor(60, 60, 60);
          const starLines = doc.splitTextToSize(q.star_tips, contentWidth - 10);
          starLines.forEach(line => {
            doc.text(line, margin + 5, yPosition);
            yPosition += 3.5;
          });
          yPosition += 1;
        }

        // Company context
        if (q.company_context) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9);
          doc.setTextColor(80, 80, 80);
          doc.text('Company Context:', margin, yPosition);
          yPosition += 3;
          
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9);
          doc.setTextColor(60, 60, 60);
          const ctxLines = doc.splitTextToSize(q.company_context, contentWidth - 10);
          ctxLines.forEach(line => {
            doc.text(line, margin + 5, yPosition);
            yPosition += 3.5;
          });
        }

        yPosition += 6;
      });
    }

    // Interview tips footer
    if (yPosition > pageHeight - 40) {
      doc.addPage();
      yPosition = margin;
    }

    doc.setDrawColor(100, 100, 100);
    doc.setLineWidth(0.5);
    doc.line(margin, yPosition, pageWidth - margin, yPosition);
    yPosition += 6;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(0, 0, 0);
    doc.text('Interview Tips', margin, yPosition);
    yPosition += 5;

    const tips = [
      '• Research the company culture, recent news, and key products before the interview',
      '• Practice your STAR responses out loud 2-3 times',
      '• Prepare specific examples with quantifiable results',
      '• Ask thoughtful questions about the role and company values',
      '• Dress professionally and arrive 10-15 minutes early',
      '• Follow up with a thank you email within 24 hours'
    ];

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(60, 60, 60);
    tips.forEach(tip => {
      doc.text(tip, margin, yPosition);
      yPosition += 5;
    });

    // Convert to data URL
    const pdfArrayBuffer = doc.output('arraybuffer');
    const pdfBytes = new Uint8Array(pdfArrayBuffer);
    let base64 = '';
    for (let i = 0; i < pdfBytes.length; i++) {
      base64 += String.fromCharCode(pdfBytes[i]);
    }
    const interviewPrepUrl = `data:application/pdf;base64,${btoa(base64)}`;

    return Response.json({
      success: true,
      interviewPrepUrl: interviewPrepUrl
    });

  } catch (error) {
    console.error('Error in generateInterviewPrepPdf:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});