import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { Document, Packer, Paragraph, TextRun, HeadingLevel, UnorderedList, AlignmentType } from 'npm:docx@8.0.0';

Deno.serve(async (req) => {
  console.log('=== generateResumeWord function called ===');
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { resumeData, optimization } = await req.json();

    if (!resumeData) {
      return Response.json({ error: 'resumeData required' }, { status: 400 });
    }

    // Apply optimized bullets if optimization data provided
    let finalResumeData = JSON.parse(JSON.stringify(resumeData));
    if (optimization?.optimized_bullets && finalResumeData.experience) {
      const bulletMap = {};
      optimization.optimized_bullets.forEach(bullet => {
        if (bullet.original) {
          bulletMap[bullet.original.trim()] = bullet.optimized;
        }
      });

      finalResumeData.experience.forEach(job => {
        if (job.bullets && Array.isArray(job.bullets)) {
          job.bullets = job.bullets.map(bullet => bulletMap[bullet.trim()] || bullet);
        }
      });
      console.log('Applied optimized bullets to Word doc');
    }

    const sections = [];

    // Contact info
    if (finalResumeData.contact?.name) {
      sections.push(
        new Paragraph({
          text: finalResumeData.contact.name,
          heading: HeadingLevel.HEADING_1,
          bold: true,
          size: 28 * 2
        })
      );

      const contactParts = [
        finalResumeData.contact.address,
        finalResumeData.contact.phone,
        finalResumeData.contact.email
      ].filter(Boolean);

      if (contactParts.length > 0) {
        sections.push(
          new Paragraph({
            text: contactParts.join(' | '),
            spacing: { after: 400 }
          })
        );
      }
    }

    // Summary
    if (finalResumeData.summary && finalResumeData.summary.trim()) {
      sections.push(
        new Paragraph({
          text: 'PROFESSIONAL SUMMARY',
          heading: HeadingLevel.HEADING_2,
          bold: true,
          spacing: { before: 200, after: 100 }
        }),
        new Paragraph({
          text: finalResumeData.summary,
          spacing: { after: 400 }
        })
      );
    }

    // Experience
    if (finalResumeData.experience && finalResumeData.experience.length > 0) {
      sections.push(
        new Paragraph({
          text: 'PROFESSIONAL EXPERIENCE',
          heading: HeadingLevel.HEADING_2,
          bold: true,
          spacing: { before: 200, after: 100 }
        })
      );

      finalResumeData.experience.forEach((job) => {
        const jobTitle = `${job.position || ''}${job.company ? ' | ' + job.company : ''}`.trim();
        
        if (jobTitle) {
          sections.push(
            new Paragraph({
              text: jobTitle,
              bold: true,
              spacing: { before: 100, after: 0 }
            })
          );
        }

        if (job.dates) {
          sections.push(
            new Paragraph({
              text: job.dates,
              italics: true,
              spacing: { after: 100 }
            })
          );
        }

        if (job.bullets && Array.isArray(job.bullets)) {
          sections.push(
            new UnorderedList({
              children: job.bullets.map(bullet =>
                new Paragraph({
                  text: bullet,
                  spacing: { line: 280 }
                })
              ),
              spacing: { after: 200 }
            })
          );
        }
      });
    }

    // Education
    if (finalResumeData.education && finalResumeData.education.length > 0) {
      sections.push(
        new Paragraph({
          text: 'EDUCATION',
          heading: HeadingLevel.HEADING_2,
          bold: true,
          spacing: { before: 200, after: 100 }
        })
      );

      finalResumeData.education.forEach((edu) => {
        const degree = `${edu.degree || ''}${edu.major ? ' — ' + edu.major : ''}`.trim();
        
        if (degree) {
          sections.push(
            new Paragraph({
              text: degree,
              bold: true,
              spacing: { before: 100, after: 0 }
            })
          );
        }

        const university = `${edu.university || ''}${edu.location ? ', ' + edu.location : ''}`.trim();
        if (university) {
          sections.push(
            new Paragraph({
              text: university,
              spacing: { after: 50 }
            })
          );
        }

        if (edu.graduation) {
          sections.push(
            new Paragraph({
              text: `Graduated: ${edu.graduation}`,
              spacing: { after: 200 }
            })
          );
        }
      });
    }

    // Skills
    if (finalResumeData.skills && Object.keys(finalResumeData.skills).length > 0) {
      sections.push(
        new Paragraph({
          text: 'SKILLS & TOOLS',
          heading: HeadingLevel.HEADING_2,
          bold: true,
          spacing: { before: 200, after: 100 }
        })
      );

      Object.entries(finalResumeData.skills).forEach(([category, skills]) => {
        if (Array.isArray(skills) && skills.length > 0) {
          sections.push(
            new Paragraph({
              text: `${category}: ${skills.join(', ')}`,
              spacing: { after: 100 }
            })
          );
        }
      });
    }

    // Create document
    const doc = new Document({
      sections: [{
        children: sections
      }]
    });

    // Generate Word file
    const buffer = await Packer.toBuffer(doc);
    
    // Convert buffer to base64 for data URL
    const base64 = btoa(String.fromCharCode(...new Uint8Array(buffer)));
    const wordUrl = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${base64}`;

    console.log('Word document generated successfully');

    return Response.json({
      success: true,
      wordUrl
    });

  } catch (error) {
    console.error('Error in generateResumeWord:', error.message);
    return Response.json({ 
      error: error.message
    }, { status: 500 });
  }
});