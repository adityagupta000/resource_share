/\*\*

- Logging Standards & Guidelines
-
- This document outlines the standardized logging approach across the application.
- All developers should follow these patterns for consistency.
  \*/

/\*\*

- LOGGING PATTERNS
-
- Usage:
- - Use logger._ instead of console._ for all application logs
- - Provide context information for debugging
- - Use appropriate log levels
    \*/

/\*\*

- LOG LEVEL USAGE:
-
- logger.debug() - Development debugging, verbose information
- logger.info() - Important application events, successful operations
- logger.warn() - Warnings, deprecated features, recoverable errors
- logger.error() - Errors that need immediate attention
- logger.fatal() - Critical failures, application shutdown events
  \*/

/\*\*

- PATTERN 1: API Request Logging
-
- ✅ CORRECT:
-
- export async function GET(request: NextRequest) {
-     try {
-       const startTime = Date.now();
-       const userId = await getUser();
-
-       // Fetch data...
-       const data = await fetchData();
-
-       const duration = Date.now() - startTime;
-       logger.info("API request successful", {
-         userId,
-         endpoint: "/api/resources",
-         method: "GET",
-         duration,
-         resultCount: data.length,
-       });
-
-       return NextResponse.json(data);
-     } catch (error) {
-       logger.error("API request failed", error as Error, {
-         endpoint: "/api/resources",
-         method: "GET",
-       });
-       return NextResponse.json({}, { status: 500 });
-     }
- }
-
- ❌ AVOID:
- console.log("Fetching resources...");
- console.error("Error:", error);
  \*/

/\*\*

- PATTERN 2: Database Operation Logging
-
- ✅ CORRECT:
-
- const { data, error } = await supabase
-     .from("resources")
-     .select("*")
-     .limit(10);
-
- if (error) {
-     logger.error("Database query failed", error, {
-       table: "resources",
-       operation: "select",
-       limit: 10,
-     });
-     throw error;
- }
-
- logger.debug("Query executed successfully", {
-     table: "resources",
-     rowsReturned: data?.length,
- });
-
- ❌ AVOID:
- console.log("Fetching from DB...");
  \*/

/\*\*

- PATTERN 3: Authentication/Authorization Logging
-
- ✅ CORRECT:
-
- const user = await getUser();
- if (!user) {
-     logger.warn("Unauthorized access attempt", {
-       endpoint: "/api/protected",
-       ip: request.headers.get("x-forwarded-for"),
-     });
-     return NextResponse.json({}, { status: 401 });
- }
-
- logger.info("User authenticated", { userId: user.id });
-
- ❌ AVOID:
- console.error("User not authenticated");
  \*/

/\*\*

- PATTERN 4: Business Logic Logging
-
- ✅ CORRECT:
-
- logger.info("Resource uploaded", {
-     userId,
-     resourceId,
-     filename,
-     fileSize,
-     category,
- });
-
- logger.warn("Duplicate resource detected", {
-     userId,
-     title: duplicateTitle,
- });
-
- ❌ AVOID:
- console.log(`Resource ${id} uploaded by ${userId}`);
  \*/

/\*\*

- CONTEXT OBJECT GUIDELINES:
-
- Include relevant information for debugging:
- - userId: The authenticated user's ID
- - requestId: Unique request identifier (for tracing)
- - endpoint: API route or function name
- - method: HTTP method (GET, POST, etc.)
- - duration: Execution time in ms
- - status: Result status (success/failure/partial)
- - count: Number of items affected/returned
-
- Example:
- logger.info("Operation completed", {
-     userId: "user-123",
-     endpoint: "/api/resources",
-     method: "POST",
-     duration: 245,
-     status: "success",
-     resourceCount: 42,
- });
  \*/

/\*\*

- ERROR LOGGING GUIDELINES:
-
- Always provide:
- 1.  The Error object as second parameter
- 2.  Context information
- 3.  Operation that was being performed
-
- ✅ CORRECT:
- try {
-     await operation();
- } catch (error) {
-     logger.error("Operation failed", error as Error, {
-       operation: "uploadFile",
-       userId,
-       fileSize,
-     });
- }
-
- ❌ AVOID:
- console.error("Error:", error.message);
- logger.error("Failed"); // Missing error object and context
  \*/

/\*\*

- SENSITIVE DATA GUIDELINES:
-
- NEVER log:
- - Passwords or API keys
- - Email addresses (unless necessary)
- - Phone numbers
- - Personal identification numbers
- - Full token values
-
- DO log (redacted):
- - User IDs (not email)
- - Shortened token IDs
- - Operation types
- - Status codes
- - Timestamps
    \*/

/\*\*

- IMPLEMENTATION CHECKLIST:
-
- In every API route, ensure:
- [ ] Import logger from @/lib/logger
- [ ] Log on successful completion (logger.info)
- [ ] Log all errors (logger.error)
- [ ] Include operation context
- [ ] Never use console.log/error directly
- [ ] Redact sensitive information
-
- In every component/function:
- [ ] Use logger for errors rather than console
- [ ] Include useful context for debugging
- [ ] Avoid logging sensitive data
      \*/
