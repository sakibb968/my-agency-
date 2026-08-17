import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import { GoogleGenAI, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// In-memory store for inquiries and bookings during session
interface InquiryRecord {
  id: string;
  fullName: string;
  email: string;
  company?: string;
  serviceType: string;
  budgetRange: string;
  timeline: string;
  projectDescription: string;
  attachments?: string[];
  submittedAt: string;
  status: 'received' | 'in_review' | 'contacted';
}

interface BookingRecord {
  id: string;
  fullName: string;
  email: string;
  company?: string;
  date: string;
  timeSlot: string;
  timezone: string;
  topic: string;
  meetLink: string;
  bookedAt: string;
}

const inquiries: InquiryRecord[] = [
  {
    id: 'INQ-9482',
    fullName: 'Alexander Wright',
    email: 'a.wright@solaris-capital.io',
    company: 'Solaris Capital',
    serviceType: 'Web Application',
    budgetRange: '$25,000 – $50,000',
    timeline: '1 – 2 months',
    projectDescription: 'We require a next-generation real-time asset portfolio dashboard with WebSocket streaming and high-security authentication.',
    submittedAt: new Date(Date.now() - 3600000 * 5).toISOString(),
    status: 'in_review'
  }
];

const bookings: BookingRecord[] = [];

// Lazy Gemini client helper
let genAiClient: GoogleGenAI | null = null;
function getGenAiClient(): GoogleGenAI | null {
  if (!genAiClient && process.env.GEMINI_API_KEY) {
    genAiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return genAiClient;
}

// -------------------------------------------------------------
// API Endpoints
// -------------------------------------------------------------

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    agency: 'SkyUp Digital Agency',
    timestamp: new Date().toISOString()
  });
});

// Contact Form Submission
app.post('/api/contact', (req, res) => {
  try {
    const { fullName, email, company, serviceType, budgetRange, timeline, projectDescription, attachments } = req.body;

    if (!fullName || !email || !projectDescription) {
      return res.status(400).json({
        error: 'Please provide full name, email address, and project description.'
      });
    }

    // Basic email format check
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        error: 'Please provide a valid email address.'
      });
    }

    const newInquiry: InquiryRecord = {
      id: `INQ-${Math.floor(1000 + Math.random() * 9000)}`,
      fullName: fullName.trim(),
      email: email.trim().toLowerCase(),
      company: company ? company.trim() : undefined,
      serviceType: serviceType || 'General Inquiries',
      budgetRange: budgetRange || '$5,000 – $15,000',
      timeline: timeline || 'Flexible',
      projectDescription: projectDescription.trim(),
      attachments: Array.isArray(attachments) ? attachments : [],
      submittedAt: new Date().toISOString(),
      status: 'received'
    };

    inquiries.unshift(newInquiry);

    return res.status(201).json({
      success: true,
      message: 'Inquiry received successfully! A SkyUp Managing Partner will review your tracking & development brief within 12 hours.',
      inquiry: newInquiry,
      slaHours: 12,
      directContact: {
        email: 'partnerships@skyup.agency',
        phone: '+1 (415) 890-3490',
        headquarters: 'San Francisco, CA & London, UK'
      }
    });
  } catch (err: any) {
    console.error('Error saving contact submission:', err);
    return res.status(500).json({ error: 'Failed to process inquiry. Please try again.' });
  }
});

// List recent inquiries (for admin/demo tracker)
app.get('/api/inquiries', (req, res) => {
  res.json({
    total: inquiries.length,
    inquiries
  });
});

// Schedule Consultation Endpoint
app.post('/api/schedule-consultation', (req, res) => {
  try {
    const { fullName, email, company, date, timeSlot, timezone, topic } = req.body;

    if (!fullName || !email || !date || !timeSlot) {
      return res.status(400).json({ error: 'Missing required booking fields.' });
    }

    const bookingId = `SKY-CALL-${Math.floor(1000 + Math.random() * 9000)}`;
    const meetId = `sky-${Math.random().toString(36).substring(2, 6)}-${Math.random().toString(36).substring(2, 6)}`;
    const meetLink = `https://meet.google.com/${meetId}`;

    const newBooking: BookingRecord = {
      id: bookingId,
      fullName: fullName.trim(),
      email: email.trim().toLowerCase(),
      company: company ? company.trim() : undefined,
      date,
      timeSlot,
      timezone: timezone || 'America/Los_Angeles',
      topic: topic || 'Tracking, Ads & Development Strategy',
      meetLink,
      bookedAt: new Date().toISOString()
    };

    bookings.unshift(newBooking);

    // Generate simulated .ics iCalendar data for download
    const icsContent = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//SkyUp Digital Agency//Strategy Session//EN',
      'BEGIN:VEVENT',
      `UID:${bookingId}@skyup.agency`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`,
      `SUMMARY:SkyUp Discovery & Architecture Session - ${fullName}`,
      `DESCRIPTION:30-minute tracking, ads & web development discovery session with SkyUp Digital Agency. Meeting link: ${meetLink}`,
      `LOCATION:${meetLink}`,
      'STATUS:CONFIRMED',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');

    return res.status(201).json({
      success: true,
      booking: newBooking,
      icsData: icsContent,
      message: `Consultation confirmed for ${date} at ${timeSlot} (${timezone || 'PST'}). A calendar invitation has been dispatched.`
    });
  } catch (err: any) {
    console.error('Error scheduling consultation:', err);
    return res.status(500).json({ error: 'Failed to schedule consultation.' });
  }
});

// Instant AI Scope & Proposal Generator (Powered by Gemini)
app.post('/api/generate-proposal', async (req, res) => {
  try {
    const {
      projectName,
      clientName,
      email,
      company,
      industry,
      projectType,
      primaryGoal,
      targetAudience,
      budget,
      timeline,
      featureRequirements
    } = req.body;

    if (!projectName || !projectType) {
      return res.status(400).json({ error: 'Project name and project type are required.' });
    }

    const ai = getGenAiClient();

    if (ai) {
      const prompt = `You are the Principal Solutions Architect and Growth Director at SkyUp Digital Agency, an elite agency specializing in:
- Google Tag Manager (GTM) Client-side & Server-side
- Google Analytics 4 (GA4) Custom DataLayer & E-Commerce Funnel Analytics
- Meta Pixel & Server-Side Tracking (Meta Conversions API / CAPI with Deduplication)
- Google Conversion Tracking, Enhanced Conversions & Consent Mode v2
- Meta Ads (Facebook/Instagram) & Google Ads (Search, Performance Max, Shopping) Full-Funnel Scaling
- Shopify Web Development (Custom Liquid 2.0 Themes, Headless Hydrogen, Checkout Extensibility, Speed Optimization)
- Custom Code Web Development (React 19, TypeScript, Tailwind CSS, Next.js)
- Software Engineering & SaaS Cloud Architecture (Node.js, PostgreSQL, APIs)

Generate a comprehensive, highly technical and persuasive bespoke Project Proposal and Scope of Work (SOW) based on the client's requirements:

Client Name: ${clientName || 'Partner'}
Company: ${company || 'Confidential Client'}
Project Title: ${projectName}
Industry: ${industry || 'E-Commerce / Technology'}
Project Type: ${projectType}
Primary Goal: ${primaryGoal || 'Tracking signal accuracy, ROAS scaling and high-converting web infrastructure'}
Target Audience: ${targetAudience || 'Modern consumers and enterprise users'}
Budget Preference: ${budget || '$5,000 – $20,000'}
Timeline: ${timeline || '2 – 6 weeks'}
Core Features / Brief: ${featureRequirements || 'Server-side tracking, high-speed Shopify/custom development, and profitable ad attribution'}

Output MUST be a structured JSON object matching this schema:
- executiveSummary: A concise, visionary 2-3 paragraph overview describing why this project will achieve peak data fidelity, high ROAS, or flawless software performance.
- recommendedSolution: Specific technical & architectural approach detailing tracking setup (GTM/GA4/CAPI), ad strategy, Shopify Liquid/React tech stack, and attribution accuracy.
- phases: Array of 4 phases (e.g. Audit & Tracking Architecture, Development & Integration, Verification & Campaign Launch, Continuous Scaling & SLA). Each phase has "phase" (string), "duration" (string, e.g. "Week 1-2"), and "deliverables" (array of 3-4 strings).
- recommendedTechStack: Array of 5-7 technologies tailored to the project (e.g., GTM Server-Side, Meta CAPI, GA4, Google Ads Enhanced Conversions, Shopify Liquid, React 19, TypeScript, Cloud Run).
- estimatedCostRange: Formatted cost range string (e.g., "$3,500 – $8,000" or "$12,000 – $20,000").
- estimatedTimeline: Formatted duration (e.g., "2 – 4 Weeks").
- keyRisksAndMitigations: Array of 3 key technical/tracking risks and SkyUp's mitigation strategy.
- projectedROI: A compelling 1-2 sentence statement on expected conversion lift, signal recovery (9.0+ EMQ), or ROAS uplift.`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummary: { type: Type.STRING },
              recommendedSolution: { type: Type.STRING },
              phases: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    phase: { type: Type.STRING },
                    duration: { type: Type.STRING },
                    deliverables: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING }
                    }
                  },
                  required: ['phase', 'duration', 'deliverables']
                }
              },
              recommendedTechStack: {
                type: Type.ARRAY,
                items: { type: Type.STRING }
              },
              estimatedCostRange: { type: Type.STRING },
              estimatedTimeline: { type: Type.STRING },
              keyRisksAndMitigations: {
                type: Type.ARRAY,
                items: { type: Type.STRING }
              },
              projectedROI: { type: Type.STRING }
            },
            required: [
              'executiveSummary',
              'recommendedSolution',
              'phases',
              'recommendedTechStack',
              'estimatedCostRange',
              'estimatedTimeline',
              'keyRisksAndMitigations',
              'projectedROI'
            ]
          }
        }
      });

      if (response.text) {
        const parsed = JSON.parse(response.text.trim());
        return res.json({
          success: true,
          source: 'gemini-2.5-flash',
          proposal: parsed
        });
      }
    }

    // High-quality fallback proposal generator if API key is not yet set or during offline preview
    const fallbackProposal = {
      executiveSummary: `For "${projectName}", SkyUp Digital Agency recommends a robust ${projectType.toLowerCase()} architecture engineered to maximize data accuracy, conversion rates, and revenue scalability. By combining server-side signal recovery, high-converting web development, and algorithmic ad optimization, this solution directly achieves your goal of ${primaryGoal || 'profitable business expansion'}.`,
      recommendedSolution: `We deploy an enterprise tracking and development foundation tailored to your exact stack (Shopify, Custom Code, or SaaS). For tracking, we configure GTM Server-Side with Meta Conversions API (CAPI) deduplication, Google Enhanced Conversions, and Consent Mode v2. For development, we deliver clean, sub-second responsive code adhering to 95+ Core Web Vitals.`,
      phases: [
        {
          phase: 'Phase 1: Tracking & Technical Audit',
          duration: 'Week 1',
          deliverables: [
            'Complete DataLayer & Pixel Audit Matrix',
            'Server-Side GTM & Cloud Architecture Blueprint',
            'Event Deduplication & Consent Mode v2 Specification'
          ]
        },
        {
          phase: 'Phase 2: Core Engineering & Tracking Setup',
          duration: 'Weeks 2–3',
          deliverables: [
            'GTM Server-Side Container on Cloud Run / Stape',
            'Meta CAPI & Google Enhanced Conversions Setup',
            'Shopify Liquid / React 19 Custom Code Build'
          ]
        },
        {
          phase: 'Phase 3: QA, Event Deduplication & Testing',
          duration: 'Week 4',
          deliverables: [
            '9.0+ Event Match Quality (EMQ) Verification',
            'Cross-Browser & iOS Safari ITP Bypass Testing',
            'Lighthouse 95+ Performance Optimization'
          ]
        },
        {
          phase: 'Phase 4: Launch, Campaign Calibration & Scaling',
          duration: 'Week 5+',
          deliverables: [
            'Live Production Deployment & DNS Verification',
            'Looker Studio Real-Time Attribution Dashboard',
            '30-Day Post-Launch SLA & Optimization Support'
          ]
        }
      ],
      recommendedTechStack: [
        'Google Tag Manager (Web & Server-Side)',
        'Meta Conversions API (CAPI) & Pixel',
        'Google Analytics 4 (GA4)',
        'Google Ads Enhanced Conversions & Consent Mode v2',
        'Shopify Liquid / React 19 & TypeScript',
        'Tailwind CSS & Node.js'
      ],
      estimatedCostRange: budget ? `${budget}` : '$3,500 – $9,500',
      estimatedTimeline: timeline || '3 – 5 Weeks',
      keyRisksAndMitigations: [
        'Browser cookie restrictions (Safari ITP / iOS): Mitigated with Server-Side GTM first-party DNS cloaking.',
        'Event mismatch / duplicate counting: Mitigated with precise event_id matching across browser and server.',
        'Page speed lag from marketing scripts: Mitigated by shifting tag execution off the browser and onto the server container.'
      ],
      projectedROI: `Projected +25% to +45% attributed revenue signal recovery, 9.0+ Meta EMQ rating, and a 20-35% reduction in blended CPA.`
    };

    return res.json({
      success: true,
      source: 'skyup-engine',
      proposal: fallbackProposal
    });
  } catch (err: any) {
    console.error('Error generating AI proposal:', err);
    return res.status(500).json({ error: 'Failed to generate proposal.' });
  }
});

// -------------------------------------------------------------
// Dev & Production Vite Middleware Setup
// -------------------------------------------------------------
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Lumen Agency Server active at http://0.0.0.0:${PORT}`);
  });
}

startServer();
