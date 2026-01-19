import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user || user.role !== 'admin') {
      return new Response('Unauthorized', { status: 401 });
    }

    const allUsers = await base44.entities.User.list();
    const allOptimizations = await base44.entities.Optimization.list();

    const userOptimizationCounts = allOptimizations.reduce((acc, opt) => {
      acc[opt.created_by] = (acc[opt.created_by] || 0) + 1;
      return acc;
    }, {});

    let csv = 'Full Name,Email,Registered Date,Optimization Count\n';

    allUsers.forEach(u => {
      const fullName = u.full_name || '';
      const email = u.email || '';
      const registeredDate = u.created_date ? new Date(u.created_date).toISOString().split('T')[0] : '';
      const optimizationCount = userOptimizationCounts[u.email] || 0;
      csv += `"${fullName}","${email}","${registeredDate}",${optimizationCount}\n`;
    });

    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': 'attachment; filename="cvmizer_users.csv"',
      },
    });

  } catch (error) {
    console.error('Error exporting users data:', error);
    return new Response('Internal Server Error', { status: 500 });
  }
});