import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user || user.role !== 'admin') {
      return Response.json({ error: 'Unauthorized' }, { status: 403 });
    }

    // Fetch all optimizations and users
    const optimizations = await base44.entities.Optimization.list();
    const users = await base44.entities.User.list();
    const userActivities = await base44.entities.UserActivity.list();

    // Calculate stats
    const totalOptimizations = optimizations.length;
    const totalUsers = users.length;
    const avgScore = optimizations.length > 0 
      ? Math.round(optimizations.reduce((sum, opt) => sum + (opt.combined_score || 0), 0) / optimizations.length)
      : 0;

    // Calculate active users (within 1 year)
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    const activeUsers = userActivities.filter(activity => new Date(activity.last_active) > oneYearAgo).length;

    // Prepare chart data
    const optimizationsByMonth = {};
    optimizations.forEach(opt => {
      const date = new Date(opt.created_date);
      const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      optimizationsByMonth[monthKey] = (optimizationsByMonth[monthKey] || 0) + 1;
    });

    const usersByMonth = {};
    users.forEach(user => {
      const date = new Date(user.created_date);
      const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      usersByMonth[monthKey] = (usersByMonth[monthKey] || 0) + 1;
    });

    // Using jsPDF to create a presentation-style PDF
    const jsPDFModule = await import('npm:jspdf@2.5.1');
    const { jsPDF } = jsPDFModule;
    
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();

    // Helper function to add slide
    const addSlide = (title, content) => {
      doc.setFillColor(15, 23, 42); // slate-900
      doc.rect(0, 0, pageWidth, pageHeight, 'F');
      
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(28);
      doc.text(title, 20, 30);
      
      if (content) {
        doc.setFontSize(14);
        const lines = doc.splitTextToSize(content, pageWidth - 40);
        doc.text(lines, 20, 50);
      }
    };

    // Slide 1: Title
    addSlide('CVMizer Platform Analytics', `Report Generated: ${new Date().toLocaleDateString()}`);
    doc.addPage();

    // Slide 2: Key Metrics
    addSlide('Key Metrics');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.text(`Total Users: ${totalUsers}`, 20, 60);
    doc.text(`Total Optimizations: ${totalOptimizations}`, 20, 80);
    doc.text(`Average Resume Score: ${avgScore}/100`, 20, 100);
    doc.text(`Active Users (Last Year): ${activeUsers}`, 20, 120);
    doc.addPage();

    // Slide 3: Growth Trends
    addSlide('Optimization Growth');
    const sortedMonths = Object.keys(optimizationsByMonth).sort();
    let yPos = 60;
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(12);
    sortedMonths.slice(-6).forEach((month) => {
      doc.text(`${month}: ${optimizationsByMonth[month]} optimizations`, 20, yPos);
      yPos += 15;
    });

    // Convert to base64
    const pdfArrayBuffer = doc.output('arraybuffer');
    const pdfBytes = new Uint8Array(pdfArrayBuffer);
    let base64 = '';
    for (let i = 0; i < pdfBytes.length; i++) {
      base64 += String.fromCharCode(pdfBytes[i]);
    }
    const base64PDF = btoa(base64);

    return Response.json({
      success: true,
      presentationUrl: `data:application/pdf;base64,${base64PDF}`,
      stats: {
        totalUsers,
        totalOptimizations,
        avgScore,
        activeUsers
      }
    });
  } catch (error) {
    console.error('Error exporting presentation:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});