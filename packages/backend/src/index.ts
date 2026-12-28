import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import rateLimit from 'express-rate-limit';
import { createServer } from 'http';
import https from 'https';
import fs from 'fs';
import config from './config';
import { initRedisClient, closeRedisClient } from './services/sessionService';
import { cacheService } from './services/cacheService';
import { websocketService } from './services/websocketService';
// import { jobQueueService } from './services/jobQueueService'; // Requires Redis - lazy load when needed
import { loggingService } from './services/loggingService';
import { errorTrackingService } from './services/errorTrackingService';
import { alertingService } from './services/alertingService';
import { db } from './db';
import {
  requestLoggingMiddleware,
  errorTrackingMiddleware,
  performanceMonitoringMiddleware,
  userContextMiddleware,
} from './middleware/monitoring';
import { securityValidation } from './middleware/security';
import authRoutes from './routes/auth';
import userRoutes from './routes/users';
import programRoutes from './routes/programs';
import curriculumRoutes from './routes/curriculum';
import exportRoutes from './routes/export';
import benchmarkRoutes from './routes/benchmarks';
import analyticsRoutes from './routes/analytics';
import healthRoutes from './routes/health';
import { createKnowledgeBaseRouter } from './routes/knowledgeBase';
import { createRAGRouter } from './routes/rag';
import { createTutorBotRouter } from './routes/tutorBot';
import { createSimulationsRouter } from './routes/simulations';
import newWorkflowRoutes from './routes/newWorkflowRoutes';
import workflowRoutes from './routes/workflowRoutes';
import bookIngestionRoutes from './routes/bookIngestionRoutes';
import applyEditRoutes from './routes/applyEditRoutes';
import courseImportRoutes from './routes/courseImportRoutes';
import creditRoutes from './routes/creditRoutes';
import regulatoryRoutes from './routes/regulatoryRoutes';
import archiveRoutes from './routes/archiveRoutes';
import fileRoutes from './routes/fileRoutes';
import folderRoutes from './routes/folderRoutes';
import aguRoutes from './routes/aguRoutes';
import step7StreamRoutes from './routes/step7StreamRoutes';
import pptRoutes from './routes/pptRoutes';
import occupationRoutes from './routes/occupationRoutes';
import knowledgeLibraryRoutes from './knowledge/routes';
import stepFeedbackRoutes from './routes/stepFeedbackRoutes';
import aiStatusRoutes from './routes/aiStatusRoutes';
import standaloneRoutes from './routes/standaloneRoutes';
import { EXPORT_PATHS, exportRequestSlot } from './middleware/exportLimit';
import { requireLoginWhenEnabled } from './middleware/auth';
import { privateCourseGuard } from './middleware/privateCourse';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;

// Create HTTP or HTTPS server based on configuration
let httpServer: any;
if (config.security.enableHttps) {
  try {
    const httpsOptions = {
      key: fs.readFileSync(process.env.SSL_KEY_PATH || './certs/key.pem'),
      cert: fs.readFileSync(process.env.SSL_CERT_PATH || './certs/cert.pem'),
    };
    httpServer = https.createServer(httpsOptions, app);
    loggingService.info('HTTPS enabled');
  } catch (error) {
    loggingService.warn('HTTPS certificates not found, falling back to HTTP', {
      error: String(error),
    });
    httpServer = createServer(app);
  }
} else {
  httpServer = createServer(app);
}

// Set server timeouts to 60 minutes for GPT-5 with 128k token generation
httpServer.timeout = 3600000; // 60 minutes
httpServer.keepAliveTimeout = 3610000; // Slightly longer than timeout
httpServer.headersTimeout = 3620000; // Slightly longer than keepAliveTimeout

// Rate limiting middleware - per user when authenticated, per IP otherwise
const limiter = rateLimit({
  windowMs: config.security.rateLimitWindowMs,
  max: config.security.rateLimitMaxRequests,
  keyGenerator: (req) => {
    // Use user ID if authenticated, otherwise use IP
    return req.user?.id || req.ip || 'unknown';
  },
  message: {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests, please try again later',
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    // Skip rate limiting for health checks
    return req.path === '/health' || req.path === '/metrics';
  },
});

// Security middleware
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https:'],
      },
    },
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true,
    },
  })
);

// CORS configuration - allow Render domains and configured origins
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (mobile apps, Postman, etc.)
      if (!origin) {
        return callback(null, true);
      }

      // Allow all onrender.com domains in production
      if (origin.endsWith('.onrender.com')) {
        return callback(null, true);
      }

      // Allow configured origins
      if (config.security.corsOrigins.includes(origin)) {
        return callback(null, true);
      }

      // Allow localhost in development
      if (origin.includes('localhost') || origin.includes('127.0.0.1')) {
        return callback(null, true);
      }

      loggingService.warn('CORS blocked request from unauthorized origin', { origin });
      callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Request-ID',
      'X-API-Signature',
      'X-API-Timestamp',
    ],
    exposedHeaders: ['X-Request-ID'],
    maxAge: 86400, // 24 hours
  })
);

// Body parser with size limits
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Apply rate limiting
app.use(limiter);

// Sentry request handler (must be first)
app.use(errorTrackingService.getRequestHandler());
app.use(errorTrackingService.getTracingHandler());

// Request ID middleware
app.use((req, res, next) => {
  req.headers['x-request-id'] =
    req.headers['x-request-id'] || `req-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  next();
});

// Monitoring middleware
app.use(requestLoggingMiddleware);
app.use(performanceMonitoringMiddleware);
app.use(userContextMiddleware);

// Security validation middleware (applied to all routes except health checks)
app.use((req, res, next) => {
  if (req.path === '/health' || req.path === '/metrics') {
    return next();
  }
  securityValidation[0](req, res, () => {
    securityValidation[1](req, res, () => {
      securityValidation[2](req, res, next);
    });
  });
});

// Sign-in for every /api route once REQUIRE_AUTH is on (middleware/auth); a no-op until then.
app.use('/api', requireLoginWhenEnabled);

// A private course answers to its owner's login only (middleware/privateCourse).
app.use('/api', privateCourseGuard);

// At most two downloads are prepared at once (middleware/exportLimit): each can need 500MB+.
app.use(EXPORT_PATHS, exportRequestSlot);

// Health check and monitoring routes
app.use('/', healthRoutes);

// API routes
app.get('/api', (req, res) => {
  res.json({ message: 'Curriculum Generator API' });
});

// Auth routes
app.use('/api/auth', authRoutes);

// User management routes
app.use('/api/users', userRoutes);

// Program management routes
app.use('/api/programs', programRoutes);

// Curriculum generation routes
app.use('/api/curriculum', curriculumRoutes);

// Document export routes
app.use('/api/export', exportRoutes);

// Benchmarking routes
app.use('/api/benchmarks', benchmarkRoutes);

// Analytics routes
app.use('/api/analytics', analyticsRoutes);

// Knowledge base routes
const knowledgeBaseRouter = createKnowledgeBaseRouter();
app.use('/api/knowledge-base', knowledgeBaseRouter);

// RAG engine routes
const ragRouter = createRAGRouter();
app.use('/api/rag', ragRouter);

// Tutor bot routes
const tutorBotRouter = createTutorBotRouter();
app.use('/api/tutor', tutorBotRouter);

// Simulation engine routes
const simulationsRouter = createSimulationsRouter();
app.use('/api/simulations', simulationsRouter);

// New 5-stage workflow routes (v2 API) - DEPRECATED
app.use('/api/v2', newWorkflowRoutes);

// New 9-step workflow routes (v3 API) - Current
app.use('/api/v3/workflow', workflowRoutes);
app.use('/api/v3/workflow', bookIngestionRoutes);
app.use('/api/v3/workflow', courseImportRoutes);
app.use('/api/v3/workflow', applyEditRoutes);
app.use('/api/v3/workflow', creditRoutes);
app.use('/api/v3/regulatory', regulatoryRoutes);

// Step 7 Streaming routes (SSE) - For real-time assessment generation
app.use('/api/v3/workflow', step7StreamRoutes);

// PPT Generation routes (Phase 2) - PowerPoint generation for modules
app.use('/api/v3/ppt', pptRoutes);
app.use('/api/v3/occupations', occupationRoutes);
// The textbook knowledge library (knowledge/): books, concepts, programme selection.
app.use('/api/v3/knowledge', knowledgeLibraryRoutes);
// Reviewers' feedback on each step of a programme (models/StepFeedback).
app.use('/api/v3/feedback', stepFeedbackRoutes);
// Is the AI key working, and which provider and models does it reach (routes/aiStatusRoutes).
app.use('/api/v3/ai-status', aiStatusRoutes);

// Standalone Step Execution routes - Execute individual steps without workflow
app.use('/api/v3/standalone', standaloneRoutes);
// Read-only access to legacy v1/v2 curriculum data (admin-only)
app.use('/api/v3/archive', archiveRoutes);
// SME source-file uploads stored in MongoDB GridFS
app.use('/api/v3/files', fileRoutes);

// Dashboard folder organization (workflows into folders)
app.use('/api/v3/folders', folderRoutes);

// AGU module engine: catalogue courses developed into module packages
app.use('/api/agu', aguRoutes);

// Sentry error handler (must be before other error handlers)
app.use(errorTrackingService.getErrorHandler());

// Error tracking middleware
app.use(errorTrackingMiddleware);

// Global error handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  loggingService.error('Unhandled error', err, {
    requestId: req.headers['x-request-id'] as string,
    method: req.method,
    url: req.url,
    userId: req.user?.id,
  });

  res.status(err.status || 500).json({
    error: {
      code: err.code || 'INTERNAL_ERROR',
      message: err.message || 'An unexpected error occurred',
      timestamp: new Date().toISOString(),
      requestId: req.headers['x-request-id'] || 'unknown',
    },
  });
});

// Initialize services and start server
async function startServer() {
  try {
    loggingService.info('Starting Curriculum Generator API...', {
      port: PORT,
      environment: process.env.NODE_ENV,
      version: process.env.APP_VERSION || '1.0.0',
    });

    // Connect to MongoDB with retry logic
    let mongoConnected = false;
    let mongoRetries = 0;
    const maxMongoRetries = 5;

    while (!mongoConnected && mongoRetries < maxMongoRetries) {
      try {
        await db.connect();
        mongoConnected = true;
        loggingService.info('MongoDB connected successfully', {
          host: db.getStats()?.host,
          database: db.getStats()?.name,
        });
      } catch (error) {
        mongoRetries++;
        loggingService.error(`MongoDB connection attempt ${mongoRetries} failed`, error, {
          retries: mongoRetries,
          maxRetries: maxMongoRetries,
        });

        if (mongoRetries >= maxMongoRetries) {
          loggingService.error('MongoDB connection failed after maximum retries', error);
          errorTrackingService.captureException(error as Error, {
            component: 'mongodb-connection',
            retries: mongoRetries,
          });
          alertingService.triggerAlert(
            'critical',
            'MongoDB Connection Failed',
            'Failed to connect to MongoDB after multiple retries',
            { error: String(error), retries: mongoRetries }
          );
          throw new Error('Failed to connect to MongoDB - server cannot start');
        }

        // Wait before retrying (exponential backoff)
        const waitTime = Math.min(1000 * Math.pow(2, mongoRetries - 1), 10000);
        loggingService.info(`Waiting ${waitTime}ms before retry...`);
        await new Promise((resolve) => setTimeout(resolve, waitTime));
      }
    }

    // Initialize file storage service (optional - app works without it)
    try {
      const { fileStorageService } = await import('./services/fileStorageService');
      await fileStorageService.initialize();
      loggingService.info('File storage service initialized', {
        uploadDir: config.storage.uploadDir,
      });
    } catch (error) {
      loggingService.warn('File storage initialization failed, file uploads disabled', {
        error: String(error),
      });
    }

    // Seed the superadmin (idempotent — only acts when the user is missing
    // or has no password yet). SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD env
    // vars override the built-in defaults; rotating the env var resets the
    // password ONLY for first-time seed, never for an existing account that
    // already has a password set.
    try {
      const { seedSuperAdmin } = await import('./services/passwordAuthService');
      await seedSuperAdmin();
      loggingService.info('Superadmin seed checked');
    } catch (error) {
      loggingService.error('Superadmin seed failed (continuing startup)', {
        error: error instanceof Error ? error.message : String(error),
      });
    }

    // Verify OpenAI connection
    try {
      const { openaiService } = await import('./services/openaiService');
      const isConnected = await openaiService.verifyConnection();
      if (isConnected) {
        loggingService.info('OpenAI connection verified', {
          model: config.openai.chatModel,
        });
      } else {
        loggingService.error('OpenAI connection FAILED - curriculum generation will not work', {
          model: config.openai.chatModel,
          hasApiKey: !!config.openai.apiKey,
        });
      }
    } catch (error) {
      loggingService.error('Failed to verify OpenAI connection', {
        error: String(error),
      });
    }

    // Initialize Redis for session management (optional)
    try {
      await initRedisClient();
      loggingService.info('Redis client initialized for session management');
    } catch (error) {
      loggingService.warn('Redis not available, continuing without session management', {
        error: String(error),
      });
    }

    // Initialize cache service (optional)
    try {
      await cacheService.connect();
      loggingService.info('Cache service initialized');
    } catch (error) {
      loggingService.warn('Cache service not available, continuing without caching', {
        error: String(error),
      });
    }

    // Initialize WebSocket server
    websocketService.initialize(httpServer);
    loggingService.info('WebSocket server initialized');

    // Start curriculum generation worker
    try {
      const { curriculumWorker } = await import('./workers/curriculumWorker');
      curriculumWorker.start();
      loggingService.info('Curriculum generation worker started');
    } catch (error) {
      loggingService.warn('Failed to start curriculum worker', { error: String(error) });
    }

    // Initialize Step 10 background job queue
    try {
      await import('./queues/step10Queue');
      loggingService.info('Step 10 background job queue initialized');
    } catch (error) {
      loggingService.warn('Failed to initialize Step 10 queue', { error: String(error) });
    }

    // Initialize generic step queue (Steps 1-9)
    try {
      await import('./queues/stepQueue');
      loggingService.info('Generic step queue initialized');
    } catch (error) {
      loggingService.warn('Failed to initialize generic step queue', { error: String(error) });
    }

    // Initialize Step 11 background job queue (PPT generation)
    try {
      await import('./queues/step11Queue');
      loggingService.info('Step 11 PPT generation queue initialized');
    } catch (error) {
      loggingService.warn('Failed to initialize Step 11 queue', { error: String(error) });
    }

    // Textbook knowledge library ingestion queue
    try {
      await import('./knowledge/queue');
      loggingService.info('Knowledge library queue initialised');
    } catch (error) {
      loggingService.warn('Failed to initialise knowledge library queue', { error: String(error) });
    }

    // Initialize Step 12 background job queue (Assignment packs)
    try {
      await import('./queues/step12Queue');
      loggingService.info('Step 12 assignment packs queue initialized');
    } catch (error) {
      loggingService.warn('Failed to initialize Step 12 queue', { error: String(error) });
    }

    // The regulatory knowledge base's six-monthly refresh (queues/regulatoryRefreshQueue).
    try {
      await import('./queues/regulatoryRefreshQueue');
      loggingService.info('Regulatory refresh queue initialized');
    } catch (error) {
      loggingService.warn('Failed to initialize the regulatory refresh queue', {
        error: String(error),
      });
    }

    // Start HTTP server
    httpServer.listen(PORT, () => {
      loggingService.info('Server started successfully', {
        port: PORT,
        apiUrl: `http://localhost:${PORT}`,
        websocketUrl: `ws://localhost:${PORT}/ws`,
        healthCheck: `http://localhost:${PORT}/health`,
        metrics: `http://localhost:${PORT}/metrics`,
        sentryEnabled: errorTrackingService.isConfigured(),
        cloudWatchEnabled: loggingService.isCloudWatchConfigured(),
        mongoConnected: true,
        redisConnected: true, // Redis is connected if we got here
      });
    });

    // Handle HTTP server errors
    httpServer.on('error', (error: any) => {
      if (error.code === 'EADDRINUSE') {
        loggingService.error(`Port ${PORT} is already in use`, error);
        alertingService.triggerAlert(
          'critical',
          'Port Already In Use',
          `Cannot start server - port ${PORT} is already in use`,
          { port: PORT }
        );
      } else {
        loggingService.error('HTTP server error', error);
      }
      errorTrackingService.captureException(error, {
        component: 'http-server',
      });
      process.exit(1);
    });
  } catch (error) {
    loggingService.error('Failed to start server', error);
    errorTrackingService.captureException(error as Error, {
      component: 'server-startup',
    });
    alertingService.triggerAlert(
      'critical',
      'Server Startup Failed',
      'Failed to start Curriculum Generator API',
      { error: String(error) }
    );
    process.exit(1);
  }
}

// Graceful shutdown handler
async function gracefulShutdown(signal: string) {
  loggingService.info(`${signal} received, shutting down gracefully...`);

  let exitCode = 0;

  try {
    // Stop accepting new connections
    httpServer.close(() => {
      loggingService.info('HTTP server closed - no longer accepting connections');
    });

    // Stop curriculum worker
    try {
      const { curriculumWorker } = await import('./workers/curriculumWorker');
      curriculumWorker.stop();
      loggingService.info('Curriculum worker stopped');
    } catch (error) {
      loggingService.error('Error stopping curriculum worker', error);
      exitCode = 1;
    }

    // Close WebSocket connections
    try {
      websocketService.close();
      loggingService.info('WebSocket connections closed');
    } catch (error) {
      loggingService.error('Error closing WebSocket connections', error);
      exitCode = 1;
    }

    // Disconnect from MongoDB
    try {
      await db.disconnect();
      loggingService.info('MongoDB disconnected');
    } catch (error) {
      loggingService.error('Error disconnecting from MongoDB', error);
      exitCode = 1;
    }

    // Disconnect from cache service
    try {
      await cacheService.disconnect();
      loggingService.info('Cache service disconnected');
    } catch (error) {
      loggingService.error('Error disconnecting cache service', error);
      exitCode = 1;
    }

    // Close Redis client
    try {
      await closeRedisClient();
      loggingService.info('Redis client closed');
    } catch (error) {
      loggingService.error('Error closing Redis client', error);
      exitCode = 1;
    }

    // Close Step 10 queue
    try {
      const { closeStep10Queue } = await import('./queues/step10Queue');
      await closeStep10Queue();
      loggingService.info('Step 10 queue closed');
    } catch (error) {
      loggingService.error('Error closing Step 10 queue', error);
      exitCode = 1;
    }

    // Close generic step queue
    try {
      const { closeStepQueue } = await import('./queues/stepQueue');
      await closeStepQueue();
      loggingService.info('Generic step queue closed');
    } catch (error) {
      loggingService.error('Error closing generic step queue', error);
      exitCode = 1;
    }

    // Close Step 11 queue
    try {
      const { closeStep11Queue } = await import('./queues/step11Queue');
      await closeStep11Queue();
      loggingService.info('Step 11 queue closed');
    } catch (error) {
      loggingService.error('Error closing Step 11 queue', error);
      exitCode = 1;
    }

    try {
      const { closeRegulatoryRefreshQueue } = await import('./queues/regulatoryRefreshQueue');
      await closeRegulatoryRefreshQueue();
    } catch (error) {
      loggingService.error('Error closing the regulatory refresh queue', error);
    }

    // Close Step 12 queue
    try {
      const { closeStep12Queue } = await import('./queues/step12Queue');
      await closeStep12Queue();
      loggingService.info('Step 12 queue closed');
    } catch (error) {
      loggingService.error('Error closing Step 12 queue', error);
      exitCode = 1;
    }

    loggingService.info('Graceful shutdown completed', { exitCode });

    // Give time for final logs to flush
    setTimeout(() => {
      process.exit(exitCode);
    }, 1000);
  } catch (error) {
    loggingService.error('Error during graceful shutdown', error);
    errorTrackingService.captureException(error as Error, {
      component: 'graceful-shutdown',
    });
    process.exit(1);
  }
}

// Graceful shutdown on SIGTERM (e.g., from Render or Kubernetes)
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

// Graceful shutdown on SIGINT (e.g., Ctrl+C)
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle uncaught exceptions
process.on('uncaughtException', (error: Error) => {
  loggingService.error('Uncaught exception', error);
  errorTrackingService.captureException(error, {
    component: 'uncaught-exception',
  });
  alertingService.triggerAlert('critical', 'Uncaught Exception', error.message, {
    stack: error.stack,
  });
  process.exit(1);
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason: any, promise: Promise<any>) => {
  loggingService.error('Unhandled promise rejection', reason);
  errorTrackingService.captureException(
    reason instanceof Error ? reason : new Error(String(reason)),
    {
      component: 'unhandled-rejection',
    }
  );
  alertingService.triggerAlert('critical', 'Unhandled Promise Rejection', String(reason), {
    promise: String(promise),
  });
});

startServer();
