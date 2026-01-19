import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  console.log('=== createResumeGoogleDoc function called ===');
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
      console.log('Applied optimized bullets to Google Doc');
    }

    const accessToken = await base44.asServiceRole.connectors.getAccessToken('googledocs');
    console.log('Got Google Docs access token');

    // Step 1: Create a new Google Doc
    const createDocResponse = await fetch('https://docs.googleapis.com/v1/documents', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        title: `${resumeData.contact?.name || 'Resume'} - Optimized Resume`
      })
    });

    if (!createDocResponse.ok) {
      throw new Error(`Failed to create Google Doc: ${createDocResponse.status}`);
    }

    const docData = await createDocResponse.json();
    const documentId = docData.documentId;
    console.log('Created Google Doc:', documentId);

    // Step 2: Build content requests to insert resume data
    const requests = [];
    let insertIndex = 1;

    // Title
    if (resumeData.contact?.name) {
      requests.push({
        insertText: {
          text: `${resumeData.contact.name}\n`,
          location: { index: insertIndex }
        }
      });
      insertIndex += resumeData.contact.name.length + 1;

      requests.push({
        updateTextStyle: {
          range: { startIndex: 1, endIndex: insertIndex - 1 },
          textStyle: {
            fontSize: { magnitude: 24, unit: 'pt' },
            bold: true
          },
          fields: 'fontSize,bold'
        }
      });
    }

    // Contact info
    if (resumeData.contact) {
      const contactParts = [
        resumeData.contact.address,
        resumeData.contact.phone,
        resumeData.contact.email
      ].filter(Boolean);

      if (contactParts.length > 0) {
        const contactText = contactParts.join(' | ') + '\n\n';
        requests.push({
          insertText: {
            text: contactText,
            location: { index: insertIndex }
          }
        });
        insertIndex += contactText.length;
      }
    }

    // Summary
    if (resumeData.summary) {
      requests.push({
        insertText: {
          text: 'PROFESSIONAL SUMMARY\n',
          location: { index: insertIndex }
        }
      });
      const summaryHeaderStart = insertIndex;
      insertIndex += 'PROFESSIONAL SUMMARY\n'.length;

      requests.push({
        updateTextStyle: {
          range: { startIndex: summaryHeaderStart, endIndex: insertIndex - 1 },
          textStyle: {
            fontSize: { magnitude: 12, unit: 'pt' },
            bold: true
          },
          fields: 'fontSize,bold'
        }
      });

      requests.push({
        insertText: {
          text: resumeData.summary + '\n\n',
          location: { index: insertIndex }
        }
      });
      insertIndex += resumeData.summary.length + 2;
    }

    // Experience
    if (finalResumeData.experience && finalResumeData.experience.length > 0) {
      requests.push({
        insertText: {
          text: 'PROFESSIONAL EXPERIENCE\n',
          location: { index: insertIndex }
        }
      });
      const expHeaderStart = insertIndex;
      insertIndex += 'PROFESSIONAL EXPERIENCE\n'.length;

      requests.push({
        updateTextStyle: {
          range: { startIndex: expHeaderStart, endIndex: insertIndex - 1 },
          textStyle: {
            fontSize: { magnitude: 12, unit: 'pt' },
            bold: true
          },
          fields: 'fontSize,bold'
        }
      });

      finalResumeData.experience.forEach((job) => {
        const jobHeader = `${job.position || ''}${job.company ? ` | ${job.company}` : ''}\n`;
        requests.push({
          insertText: {
            text: jobHeader,
            location: { index: insertIndex }
          }
        });
        const jobHeaderStart = insertIndex;
        insertIndex += jobHeader.length;

        requests.push({
          updateTextStyle: {
            range: { startIndex: jobHeaderStart, endIndex: insertIndex - 1 },
            textStyle: {
              bold: true,
              fontSize: { magnitude: 11, unit: 'pt' }
            },
            fields: 'bold,fontSize'
          }
        });

        if (job.dates) {
          requests.push({
            insertText: {
              text: job.dates + '\n',
              location: { index: insertIndex }
            }
          });
          insertIndex += job.dates.length + 1;
        }

        if (job.bullets && Array.isArray(job.bullets)) {
          job.bullets.forEach((bullet) => {
            const bulletText = `• ${bullet}\n`;
            requests.push({
              insertText: {
                text: bulletText,
                location: { index: insertIndex }
              }
            });
            insertIndex += bulletText.length;
          });
        }

        requests.push({
          insertText: {
            text: '\n',
            location: { index: insertIndex }
          }
        });
        insertIndex += 1;
      });
    }

    // Education
    if (finalResumeData.education && finalResumeData.education.length > 0) {
      requests.push({
        insertText: {
          text: 'EDUCATION\n',
          location: { index: insertIndex }
        }
      });
      const eduHeaderStart = insertIndex;
      insertIndex += 'EDUCATION\n'.length;

      requests.push({
        updateTextStyle: {
          range: { startIndex: eduHeaderStart, endIndex: insertIndex - 1 },
          textStyle: {
            fontSize: { magnitude: 12, unit: 'pt' },
            bold: true
          },
          fields: 'fontSize,bold'
        }
      });

      finalResumeData.education.forEach((edu) => {
        const degreeText = `${edu.degree || ''}${edu.major ? ` — ${edu.major}` : ''}\n`;
        if (degreeText.trim() !== '') {
          requests.push({
            insertText: {
              text: degreeText,
              location: { index: insertIndex }
            }
          });
          insertIndex += degreeText.length;
        }

        const schoolText = `${edu.university || ''}${edu.location ? `, ${edu.location}` : ''}\n`;
        if (schoolText.trim() !== '') {
          requests.push({
            insertText: {
              text: schoolText,
              location: { index: insertIndex }
            }
          });
          insertIndex += schoolText.length;
        }

        if (edu.graduation) {
          requests.push({
            insertText: {
              text: `Graduated: ${edu.graduation}\n\n`,
              location: { index: insertIndex }
            }
          });
          insertIndex += `Graduated: ${edu.graduation}\n\n`.length;
        }
      });
    }

    // Skills
    if (finalResumeData.skills && Object.keys(finalResumeData.skills).length > 0) {
      requests.push({
        insertText: {
          text: 'SKILLS & TOOLS\n',
          location: { index: insertIndex }
        }
      });
      const skillsHeaderStart = insertIndex;
      insertIndex += 'SKILLS & TOOLS\n'.length;

      requests.push({
        updateTextStyle: {
          range: { startIndex: skillsHeaderStart, endIndex: insertIndex - 1 },
          textStyle: {
            fontSize: { magnitude: 12, unit: 'pt' },
            bold: true
          },
          fields: 'fontSize,bold'
        }
      });

      Object.entries(finalResumeData.skills).forEach(([category, skills]) => {
        if (Array.isArray(skills) && skills.length > 0) {
          const skillText = `${category}: ${skills.join(', ')}\n`;
          requests.push({
            insertText: {
              text: skillText,
              location: { index: insertIndex }
            }
          });
          insertIndex += skillText.length;
        }
      });
    }

    console.log('Building batch update with', requests.length, 'requests');

    // Step 3: Batch update the document
    const updateResponse = await fetch(
      `https://docs.googleapis.com/v1/documents/${documentId}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ requests })
      }
    );

    if (!updateResponse.ok) {
      const errorText = await updateResponse.text();
      throw new Error(`Failed to update Google Doc: ${updateResponse.status} - ${errorText}`);
    }

    console.log('Google Doc created and populated successfully');

    const docUrl = `https://docs.google.com/document/d/${documentId}/edit`;

    return Response.json({
      success: true,
      documentId,
      documentUrl: docUrl
    });

  } catch (error) {
    console.error('Error in createResumeGoogleDoc:', error.message);
    return Response.json({ 
      error: error.message
    }, { status: 500 });
  }
});