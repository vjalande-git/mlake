import * as cdk from "aws-cdk-lib";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3n from "aws-cdk-lib/aws-s3-notifications";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as iam from "aws-cdk-lib/aws-iam";
import * as glue from "aws-cdk-lib/aws-glue";
import * as athena from "aws-cdk-lib/aws-athena";
import * as apigateway from "aws-cdk-lib/aws-apigateway";
import * as logs from "aws-cdk-lib/aws-logs";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as events from "aws-cdk-lib/aws-events";
import * as targets from "aws-cdk-lib/aws-events-targets";
import * as lambdaEventSources from "aws-cdk-lib/aws-lambda-event-sources";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as sqs from "aws-cdk-lib/aws-sqs";
import { Construct } from "constructs";
import * as path from "path";
import * as fs from "fs";

// ===== Constants =====
const PROJECT = "mlc-data-lake";
const GLUE_DATABASE = "mlc_data_lake";
const ATHENA_SCAN_CUTOFF_BYTES = 10_000_000_000; // 10 GB
const LAMBDA_PYTHON_RUNTIME = lambda.Runtime.PYTHON_3_12;

interface S3Source {
  type: "s3";
  name: string;
  format: "csv" | "json" | "parquet";
  columnDescriptions?: Record<string, string>;
  exampleQueries?: string[];
}

interface DynamoDBSource {
  type: "dynamodb";
  name: string;
  tableName: string;
  tableArn: string;
  streamArn: string;
  sourceAccountId?: string;
  primaryKey: string;
  sortKey?: string;
  columnDescriptions?: Record<string, string>;
  exampleQueries?: string[];
}

type DataSource = S3Source | DynamoDBSource;

export class MlcDataLakeStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // ===== Tags =====
    cdk.Tags.of(this).add("Project", PROJECT);
    cdk.Tags.of(this).add("ManagedBy", "CDK");

    // ===== Load config =====
    const configPath = path.join(__dirname, "../../tables.json");
    const allConfigs: any[] = JSON.parse(fs.readFileSync(configPath, "utf-8"));
    // Only provision infrastructure for s3/dynamodb sources; other types (e.g. athena-ctas) are externally managed
    const allSources: DataSource[] = allConfigs.filter((s: any) => s.type === "s3" || s.type === "dynamodb");
    const s3Sources = allSources.filter((s): s is S3Source => s.type === "s3");
    const dynamoSources = allSources.filter((s): s is DynamoDBSource => s.type === "dynamodb");

    // ===== S3: Data Lake Bucket =====
    const dataLakeBucket = new s3.Bucket(this, "DataLakeBucket", {
      bucketName: `${PROJECT}-${this.account}`,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      versioned: false,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      lifecycleRules: [
        {
          id: "transition-to-ia",
          transitions: [
            {
              storageClass: s3.StorageClass.INFREQUENT_ACCESS,
              transitionAfter: cdk.Duration.days(90),
            },
          ],
        },
        {
          id: "expire-athena-results",
          prefix: "athena-results/",
          expiration: cdk.Duration.days(7),
        },
        {
          id: "expire-raw-uploads",
          prefix: "raw/",
          expiration: cdk.Duration.days(30),
        },
      ],
      encryption: s3.BucketEncryption.S3_MANAGED,
    });

    // ===== Glue: Data Catalog Database =====
    new glue.CfnDatabase(this, "GlueDatabase", {
      catalogId: this.account,
      databaseInput: {
        name: GLUE_DATABASE,
        description: "MLC Data Lake - S3 and DynamoDB sources with NLQ",
      },
    });

    // ===== Glue: Crawler Role =====
    const crawlerRole = new iam.Role(this, "GlueCrawlerRole", {
      assumedBy: new iam.ServicePrincipal("glue.amazonaws.com"),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName("service-role/AWSGlueServiceRole"),
      ],
    });
    dataLakeBucket.grantRead(crawlerRole);

    // ===== Glue: CSV Classifier (ensures header row is recognized) =====
    const csvClassifier = new glue.CfnClassifier(this, "CsvClassifier", {
      csvClassifier: {
        name: `${PROJECT}-csv-with-headers`,
        containsHeader: "PRESENT",
        delimiter: ",",
        quoteSymbol: "\"",
      },
    });

    // ===== Glue: One crawler per source (S3 + DynamoDB) =====
    const crawlerMap: Record<string, string> = {};

    // Crawlers for S3 sources
    for (const source of s3Sources) {
      const crawlerName = `${PROJECT}-${source.name}`;
      crawlerMap[source.name] = crawlerName;

      const crawler = new glue.CfnCrawler(this, `Crawler-${source.name}`, {
        name: crawlerName,
        role: crawlerRole.roleArn,
        databaseName: GLUE_DATABASE,
        classifiers: [`${PROJECT}-csv-with-headers`],
        targets: {
          s3Targets: [
            { path: `s3://${dataLakeBucket.bucketName}/tables/${source.name}/` },
          ],
        },
        schemaChangePolicy: {
          updateBehavior: "UPDATE_IN_DATABASE",
          deleteBehavior: "DELETE_FROM_DATABASE",
        },
        recrawlPolicy: {
          recrawlBehavior: "CRAWL_EVERYTHING",
        },
        configuration: JSON.stringify({
          Version: 1.0,
          Grouping: { TableGroupingPolicy: "CombineCompatibleSchemas" },
          CrawlerOutput: {
            Tables: { AddOrUpdateBehavior: "MergeNewColumns" },
          },
        }),
        tags: { Project: PROJECT },
      });
      crawler.addDependency(csvClassifier);
    }

    // Glue tables for DynamoDB sources (explicit schema + partition projection)
    // Crawlers fail on deeply nested DynamoDB JSON (column types exceed 131KB limit),
    // so we define tables explicitly and let Athena discover partitions automatically.
    for (const source of dynamoSources) {
      const columns = Object.entries(source.columnDescriptions || {}).map(
        ([name, _desc]) => ({
          name: name.toLowerCase(),
          type: "string",
        })
      );

      new glue.CfnTable(this, `Table-${source.name}`, {
        catalogId: this.account,
        databaseName: GLUE_DATABASE,
        tableInput: {
          name: source.name,
          tableType: "EXTERNAL_TABLE",
          parameters: {
            classification: "json",
            // Partition projection: auto-discover year/month/day/hour partitions
            "projection.enabled": "true",
            "projection.year.type": "integer",
            "projection.year.range": "2024,2099",
            "projection.month.type": "integer",
            "projection.month.range": "1,12",
            "projection.month.digits": "2",
            "projection.day.type": "integer",
            "projection.day.range": "1,31",
            "projection.day.digits": "2",
            "projection.hour.type": "integer",
            "projection.hour.range": "0,23",
            "projection.hour.digits": "2",
            "storage.location.template": `s3://${dataLakeBucket.bucketName}/tables/${source.name}/year=\${year}/month=\${month}/day=\${day}/hour=\${hour}/`,
          },
          partitionKeys: [
            { name: "year", type: "string" },
            { name: "month", type: "string" },
            { name: "day", type: "string" },
            { name: "hour", type: "string" },
          ],
          storageDescriptor: {
            columns,
            location: `s3://${dataLakeBucket.bucketName}/tables/${source.name}/`,
            inputFormat: "org.apache.hadoop.mapred.TextInputFormat",
            outputFormat:
              "org.apache.hadoop.hive.ql.io.HiveIgnoreKeyTextOutputFormat",
            serdeInfo: {
              serializationLibrary: "org.openx.data.jsonserde.JsonSerDe",
              parameters: { "case.insensitive": "true" },
            },
          },
        },
      });
    }

    // ===== Lambda: Crawler Trigger (S3 event → start crawler) =====
    const crawlerTriggerFn = new lambda.Function(this, "CrawlerTrigger", {
      functionName: `${PROJECT}-crawler-trigger`,
      runtime: LAMBDA_PYTHON_RUNTIME,
      handler: "handler.handler",
      code: lambda.Code.fromAsset(
        path.join(__dirname, "../../lambdas/crawler_trigger")
      ),
      timeout: cdk.Duration.seconds(30),
      memorySize: 128,
      environment: {
        CRAWLER_MAP: JSON.stringify(crawlerMap),
      },
      logRetention: logs.RetentionDays.TWO_WEEKS,
    });

    crawlerTriggerFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["glue:StartCrawler"],
        resources: s3Sources.map(
          (s) => `arn:aws:glue:${this.region}:${this.account}:crawler/${PROJECT}-${s.name}`
        ),
      })
    );

    // S3 event: any file created under tables/ triggers the crawler
    dataLakeBucket.addEventNotification(
      s3.EventType.OBJECT_CREATED,
      new s3n.LambdaDestination(crawlerTriggerFn),
      { prefix: "tables/" }
    );

    // ===== Lambda: Parquet Converter (raw/ → tables/ as Parquet) =====
    const awsSdkPandasLayer = lambda.LayerVersion.fromLayerVersionArn(
      this,
      "AwsSdkPandasLayer",
      `arn:aws:lambda:${this.region}:336392948345:layer:AWSSDKPandas-Python312:15`
    );

    const parquetConverterFn = new lambda.Function(this, "ParquetConverter", {
      functionName: `${PROJECT}-parquet-converter`,
      runtime: LAMBDA_PYTHON_RUNTIME,
      handler: "handler.handler",
      code: lambda.Code.fromAsset(
        path.join(__dirname, "../../lambdas/parquet_converter")
      ),
      layers: [awsSdkPandasLayer],
      timeout: cdk.Duration.minutes(5),
      memorySize: 1024,
      environment: {
        DATA_LAKE_BUCKET: dataLakeBucket.bucketName,
      },
      logRetention: logs.RetentionDays.TWO_WEEKS,
    });

    dataLakeBucket.grantReadWrite(parquetConverterFn);

    // S3 event: any file created under raw/ triggers the Parquet converter
    dataLakeBucket.addEventNotification(
      s3.EventType.OBJECT_CREATED,
      new s3n.LambdaDestination(parquetConverterFn),
      { prefix: "raw/" }
    );

    // ===== Build source metadata for NLQ prompt enrichment =====
    // Column descriptions are read from bundled tables.json, not env vars (4KB limit).
    const sourceMetadata = allConfigs
      .filter((s: any) => !s.hidden)  // Exclude hidden tables from NLQ schema
      .map((s: any) => {
        const base: Record<string, any> = {
          name: s.name,
          type: s.type,
        };
        if (s.type === "s3") base.format = s.format;
        if (s.type === "dynamodb" || s.type === "athena-ctas") {
          if (s.primaryKey) base.primaryKey = s.primaryKey;
          if (s.sortKey) base.sortKey = s.sortKey;
          if (s.format) base.format = s.format;
        }
        return base;
      });

    // ===== DynamoDB: Stream Processor + Initial Loader =====
    // Table prefix map: DynamoDB table name → S3 prefix
    const tablePrefixMap: Record<string, string> = {};
    for (const source of dynamoSources) {
      tablePrefixMap[source.tableName] = source.name;
    }

    // Split DynamoDB sources: same-account vs cross-account
    const sameAccountDynamo = dynamoSources.filter(
      (s) => !s.sourceAccountId || s.sourceAccountId === this.account
    );
    const crossAccountDynamo = dynamoSources.filter(
      (s) => s.sourceAccountId && s.sourceAccountId !== this.account
    );

    if (dynamoSources.length > 0) {
      // --- Stream Processor Lambda ---
      const lambdasDir = path.join(__dirname, "../../lambdas");
      const streamProcessorFn = new lambda.Function(this, "StreamProcessor", {
        functionName: `${PROJECT}-stream-processor`,
        runtime: LAMBDA_PYTHON_RUNTIME,
        handler: "handler.handler",
        code: lambda.Code.fromAsset(lambdasDir, {
          bundling: {
            image: LAMBDA_PYTHON_RUNTIME.bundlingImage,
            command: ["bash", "-c", "cp -r /asset-input/stream_processor/* /asset-input/shared/* /asset-output/"],
            local: {
              tryBundle(outputDir: string) {
                const { execSync } = require("child_process");
                execSync(`cp -r ${lambdasDir}/stream_processor/* ${lambdasDir}/shared/* ${outputDir}/`);
                return true;
              },
            },
          },
        }),
        timeout: cdk.Duration.minutes(2),
        memorySize: 256,
        environment: {
          DATA_LAKE_BUCKET: dataLakeBucket.bucketName,
          TABLE_PREFIX_MAP: JSON.stringify(tablePrefixMap),
        },
        logRetention: logs.RetentionDays.TWO_WEEKS,
      });

      dataLakeBucket.grantWrite(streamProcessorFn);

      // DLQ for poison records that fail after bisect + retries
      const streamDlq = new sqs.Queue(this, "StreamProcessorDLQ", {
        queueName: `${PROJECT}-stream-processor-dlq`,
        retentionPeriod: cdk.Duration.days(14),
        encryption: sqs.QueueEncryption.SQS_MANAGED,
      });

      // Wire same-account DynamoDB streams directly
      for (const source of sameAccountDynamo) {
        streamProcessorFn.addEventSource(
          new lambdaEventSources.DynamoEventSource(
            dynamodb.Table.fromTableAttributes(this, `DdbTable-${source.name}`, {
              tableArn: source.tableArn,
              tableStreamArn: source.streamArn,
            }),
            {
              startingPosition: lambda.StartingPosition.TRIM_HORIZON,
              batchSize: 100,
              maxBatchingWindow: cdk.Duration.seconds(30),
              retryAttempts: 3,
              bisectBatchOnError: true,
              reportBatchItemFailures: true,
              onFailure: new lambdaEventSources.SqsDlq(streamDlq),
            }
          )
        );
      }

      // --- Cross-account DynamoDB via EventBridge Pipes ---
      if (crossAccountDynamo.length > 0) {
        const sourceAccountIds = [
          ...new Set(crossAccountDynamo.map((s) => s.sourceAccountId!)),
        ];

        // EventBridge custom bus to receive cross-account DynamoDB stream events
        const cdcBus = new events.EventBus(this, "CdcEventBus", {
          eventBusName: `${PROJECT}-cdc`,
        });

        // Allow source accounts to put events on this bus
        for (const sourceAccount of sourceAccountIds) {
          cdcBus.addToResourcePolicy(new iam.PolicyStatement({
            sid: `Allow-${sourceAccount}`,
            effect: iam.Effect.ALLOW,
            principals: [new iam.AccountPrincipal(sourceAccount)],
            actions: ["events:PutEvents"],
            resources: [cdcBus.eventBusArn],
          }));
        }

        // Rule: route DynamoDB CDC events to the stream processor Lambda
        new events.Rule(this, "CdcToStreamProcessor", {
          eventBus: cdcBus,
          ruleName: `${PROJECT}-cdc-to-stream-processor`,
          eventPattern: {
            source: [`${PROJECT}.cdc`],
          },
          targets: [new targets.LambdaFunction(streamProcessorFn)],
        });

        // Output the bus ARN for source account pipe setup
        new cdk.CfnOutput(this, "CdcEventBusArn", {
          value: cdcBus.eventBusArn,
          description: "EventBridge bus ARN for cross-account DynamoDB CDC pipes",
        });
      }

      // --- Initial Loader Lambda ---
      const initialLoaderFn = new lambda.Function(this, "InitialLoader", {
        functionName: `${PROJECT}-initial-loader`,
        runtime: LAMBDA_PYTHON_RUNTIME,
        handler: "handler.handler",
        code: lambda.Code.fromAsset(lambdasDir, {
          bundling: {
            image: LAMBDA_PYTHON_RUNTIME.bundlingImage,
            command: ["bash", "-c", "cp -r /asset-input/initial_loader/* /asset-input/shared/* /asset-output/"],
            local: {
              tryBundle(outputDir: string) {
                const { execSync } = require("child_process");
                execSync(`cp -r ${lambdasDir}/initial_loader/* ${lambdasDir}/shared/* ${outputDir}/`);
                return true;
              },
            },
          },
        }),
        timeout: cdk.Duration.minutes(15),
        memorySize: 512,
        environment: {
          DATA_LAKE_BUCKET: dataLakeBucket.bucketName,
          ALLOWED_ROLE_ARNS: crossAccountDynamo.length > 0
            ? [...new Set(crossAccountDynamo.map((s) => s.sourceAccountId!))].map(
                (acct) => `arn:aws:iam::${acct}:role/${PROJECT}-cross-account-scan`
              ).join(",")
            : "",
        },
        logRetention: logs.RetentionDays.TWO_WEEKS,
      });

      dataLakeBucket.grantWrite(initialLoaderFn);

      // Grant DynamoDB scan access for same-account initial load
      for (const source of sameAccountDynamo) {
        initialLoaderFn.addToRolePolicy(
          new iam.PolicyStatement({
            actions: ["dynamodb:Scan", "dynamodb:DescribeTable"],
            resources: [source.tableArn],
          })
        );
      }

      // Grant sts:AssumeRole for cross-account initial load
      if (crossAccountDynamo.length > 0) {
        const sourceAccountIds = [
          ...new Set(crossAccountDynamo.map((s) => s.sourceAccountId!)),
        ];
        initialLoaderFn.addToRolePolicy(
          new iam.PolicyStatement({
            actions: ["sts:AssumeRole"],
            resources: sourceAccountIds.map(
              (acct) => `arn:aws:iam::${acct}:role/${PROJECT}-cross-account-scan`
            ),
          })
        );
      }

      // --- Compaction Lambda (JSONL → Parquet, scheduled) ---
      const compactionFn = new lambda.Function(this, "Compaction", {
        functionName: `${PROJECT}-compaction`,
        runtime: LAMBDA_PYTHON_RUNTIME,
        handler: "handler.handler",
        code: lambda.Code.fromAsset(
          path.join(__dirname, "../../lambdas/compaction")
        ),
        layers: [awsSdkPandasLayer],
        timeout: cdk.Duration.minutes(10),
        memorySize: 2048,
        environment: {
          DATA_LAKE_BUCKET: dataLakeBucket.bucketName,
          SOURCE_METADATA: JSON.stringify(sourceMetadata),
        },
        logRetention: logs.RetentionDays.TWO_WEEKS,
      });

      dataLakeBucket.grantReadWrite(compactionFn);

      // Schedule: run compaction every hour
      new events.Rule(this, "CompactionSchedule", {
        ruleName: `${PROJECT}-compaction-hourly`,
        schedule: events.Schedule.rate(cdk.Duration.hours(1)),
        targets: [new targets.LambdaFunction(compactionFn)],
      });
    }

    // ===== Athena: Workgroup =====
    new athena.CfnWorkGroup(this, "AthenaWorkgroup", {
      name: PROJECT,
      state: "ENABLED",
      workGroupConfiguration: {
        resultConfiguration: {
          outputLocation: `s3://${dataLakeBucket.bucketName}/athena-results/`,
          encryptionConfiguration: { encryptionOption: "SSE_S3" },
        },
        enforceWorkGroupConfiguration: true,
        publishCloudWatchMetricsEnabled: true,
        bytesScannedCutoffPerQuery: ATHENA_SCAN_CUTOFF_BYTES,
      },
      tags: [{ key: "Project", value: PROJECT }],
    });

    // ===== Lambda: Query API =====
    const queryApiCodePath = path.join(__dirname, "../../lambdas/query_api");
    const queryApiFn = new lambda.Function(this, "QueryApi", {
      functionName: `${PROJECT}-query-api`,
      runtime: LAMBDA_PYTHON_RUNTIME,
      handler: "handler.handler",
      code: lambda.Code.fromAsset(queryApiCodePath, {
        bundling: {
          image: LAMBDA_PYTHON_RUNTIME.bundlingImage,
          command: [
            "bash",
            "-c",
            "pip install -r requirements.txt -t /asset-output && cp -r . /asset-output/",
          ],
          local: {
            tryBundle(outputDir: string) {
              const { execSync } = require("child_process");
              execSync(
                `pip3 install -r ${queryApiCodePath}/requirements.txt -t ${outputDir} --quiet --platform manylinux2014_x86_64 --only-binary=:all: --python-version 3.12 && cp -r ${queryApiCodePath}/. ${outputDir}/ && cp ${configPath} ${outputDir}/tables.json`
              );
              return true;
            },
          },
        },
      }),
      timeout: cdk.Duration.minutes(15),
      memorySize: 3008,
      environment: {
        GLUE_DATABASE,
        ATHENA_WORKGROUP: PROJECT,
        ATHENA_OUTPUT_LOCATION: `s3://${dataLakeBucket.bucketName}/athena-results/`,
        SOURCE_METADATA: JSON.stringify(sourceMetadata),
        SCHEMA_CACHE_TTL: "300",
        CORS_ORIGINS: "http://localhost:3000",
      },
      logRetention: logs.RetentionDays.TWO_WEEKS,
    });

    // Grant Bedrock invoke access for Claude
    queryApiFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["bedrock:InvokeModel"],
        resources: [
          "arn:aws:bedrock:*::foundation-model/anthropic.*",
          `arn:aws:bedrock:*:${this.account}:inference-profile/*`,
          "arn:aws:bedrock:*::inference-profile/*",
        ],
      })
    );

    queryApiFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: [
          "aws-marketplace:ViewSubscriptions",
        ],
        resources: ["*"],
      })
    );

    queryApiFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: [
          "athena:StartQueryExecution",
          "athena:GetQueryExecution",
          "athena:GetQueryResults",
          "athena:StopQueryExecution",
        ],
        resources: [`arn:aws:athena:${this.region}:${this.account}:workgroup/${PROJECT}`],
      })
    );

    queryApiFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: [
          "glue:GetDatabase",
          "glue:GetDatabases",
          "glue:GetTable",
          "glue:GetTables",
          "glue:GetPartitions",
        ],
        resources: [
          `arn:aws:glue:${this.region}:${this.account}:catalog`,
          `arn:aws:glue:${this.region}:${this.account}:database/${GLUE_DATABASE}`,
          `arn:aws:glue:${this.region}:${this.account}:table/${GLUE_DATABASE}/*`,
        ],
      })
    );

    dataLakeBucket.grantReadWrite(queryApiFn);

    // ===== Lambda Function URL (bypasses API Gateway 29s timeout) =====
    const queryApiFnUrl = queryApiFn.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE, // JWT validated in Lambda
    });

    // ===== CloudWatch Alarms =====
    const queryApiErrors = queryApiFn.metricErrors({
      period: cdk.Duration.minutes(5),
    });
    new cloudwatch.Alarm(this, "QueryApiErrorAlarm", {
      metric: queryApiErrors,
      threshold: 10,
      evaluationPeriods: 2,
      alarmDescription: `${PROJECT} Query API error rate exceeds threshold`,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
    });

    const queryApiDuration = queryApiFn.metricDuration({
      period: cdk.Duration.minutes(5),
      statistic: "p99",
    });
    new cloudwatch.Alarm(this, "QueryApiLatencyAlarm", {
      metric: queryApiDuration,
      threshold: 30000,
      evaluationPeriods: 3,
      alarmDescription: `${PROJECT} Query API p99 latency exceeds 30s`,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
    });

    // ===== Cognito: User Pool =====
    const userPool = new cognito.UserPool(this, "UserPool", {
      userPoolName: `${PROJECT}-users`,
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      autoVerify: { email: true },
      passwordPolicy: {
        minLength: 12,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const userPoolDomain = userPool.addDomain("CognitoDomain", {
      cognitoDomain: {
        domainPrefix: `${PROJECT}-${this.account}`,
      },
    });

    // ===== API Gateway =====
    const api = new apigateway.RestApi(this, "DataLakeApi", {
      restApiName: PROJECT,
      description: "MLC Data Lake - Natural Language Query API",
      deployOptions: {
        stageName: "v1",
        throttlingRateLimit: 50,
        throttlingBurstLimit: 100,
      },
    });

    const lambdaIntegration = new apigateway.LambdaIntegration(queryApiFn);

    // Cognito Authorizer
    const cognitoAuthorizer = new apigateway.CognitoUserPoolsAuthorizer(
      this,
      "CognitoAuthorizer",
      {
        cognitoUserPools: [userPool],
        authorizerName: `${PROJECT}-cognito-auth`,
        identitySource: "method.request.header.Authorization",
      }
    );

    const authMethodOptions: apigateway.MethodOptions = {
      authorizer: cognitoAuthorizer,
      authorizationType: apigateway.AuthorizationType.COGNITO,
    };

    // CORS preflight config for authenticated endpoints
    const corsOptions: apigateway.CorsOptions = {
      allowOrigins: apigateway.Cors.ALL_ORIGINS, // API Gateway preflight must be permissive; Lambda CORS middleware enforces origin
      allowMethods: apigateway.Cors.ALL_METHODS,
      allowHeaders: ["Content-Type", "Authorization", "X-Amz-Date", "X-Amz-Security-Token"],
    };

    // Unauthenticated endpoints
    api.root.addMethod("GET", lambdaIntegration); // GUI
    api.root.addResource("health").addMethod("GET", lambdaIntegration);
    const healthResource = api.root.getResource("health")!;
    healthResource.addResource("deep").addMethod("GET", lambdaIntegration);

    // Authenticated endpoints (with CORS preflight)
    const tablesResource = api.root.addResource("tables");
    tablesResource.addMethod("GET", lambdaIntegration, authMethodOptions);
    tablesResource.addCorsPreflight(corsOptions);

    const queryResource = api.root.addResource("query");
    queryResource.addMethod("POST", lambdaIntegration, authMethodOptions);
    queryResource.addCorsPreflight(corsOptions);

    const historyResource = api.root.addResource("history");
    historyResource.addMethod("GET", lambdaIntegration, authMethodOptions);
    historyResource.addCorsPreflight(corsOptions);

    const analyzeResource = api.root.addResource("analyze");
    analyzeResource.addMethod("POST", lambdaIntegration, authMethodOptions);
    analyzeResource.addCorsPreflight(corsOptions);

    const visualizeResource = api.root.addResource("visualize");
    visualizeResource.addMethod("POST", lambdaIntegration, authMethodOptions);
    visualizeResource.addCorsPreflight(corsOptions);

    const refineResource = api.root.addResource("refine");
    refineResource.addMethod("POST", lambdaIntegration, authMethodOptions);
    refineResource.addCorsPreflight(corsOptions);

    const summarizeResource = api.root.addResource("summarize");
    summarizeResource.addMethod("POST", lambdaIntegration, authMethodOptions);
    summarizeResource.addCorsPreflight(corsOptions);

    const cacheResource = api.root.addResource("cache");
    const invalidateResource = cacheResource.addResource("invalidate");
    invalidateResource.addMethod("POST", lambdaIntegration, authMethodOptions);
    invalidateResource.addCorsPreflight(corsOptions);

    // ===== Frontend: S3 + CloudFront =====
    const frontendBucket = new s3.Bucket(this, "FrontendBucket", {
      bucketName: `${PROJECT}-frontend-${this.account}`,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
    });

    const oac = new cloudfront.S3OriginAccessControl(this, "FrontendOAC", {
      signing: cloudfront.Signing.SIGV4_NO_OVERRIDE,
    });

    // Lambda Function URL origin for /api/* (strip the domain from the URL)
    const fnUrlDomain = cdk.Fn.select(2, cdk.Fn.split("/", queryApiFnUrl.url));

    const distribution = new cloudfront.Distribution(this, "FrontendCDN", {
      comment: `${PROJECT} frontend`,
      defaultRootObject: "index.html",
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(frontendBucket, {
          originAccessControl: oac,
        }),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
      },
      additionalBehaviors: {
        "/api/*": {
          origin: new origins.HttpOrigin(fnUrlDomain, {
            protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
          }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
        },
      },
      errorResponses: [
        {
          httpStatus: 403,
          responseHttpStatus: 200,
          responsePagePath: "/index.html",
          ttl: cdk.Duration.seconds(0),
        },
        {
          httpStatus: 404,
          responseHttpStatus: 200,
          responsePagePath: "/index.html",
          ttl: cdk.Duration.seconds(0),
        },
      ],
    });

    // CORS_ORIGINS: /api/* routes are same-origin via CloudFront so no CORS needed
    // in production. Only localhost is needed for local development.
    // (Moved to initial Lambda environment to avoid circular dependency with CloudFront.)

    // Set Cognito User Pool ID for in-Lambda JWT validation (Function URL bypasses API GW authorizer)
    queryApiFn.addEnvironment("COGNITO_USER_POOL_ID", userPool.userPoolId);

    // Deploy the Next.js static export to S3 + invalidate CloudFront cache
    const frontendOutDir = path.join(__dirname, "../../frontend/out");
    if (fs.existsSync(frontendOutDir)) {
      new s3deploy.BucketDeployment(this, "FrontendDeploy", {
        sources: [s3deploy.Source.asset(frontendOutDir)],
        destinationBucket: frontendBucket,
        distribution,
        distributionPaths: ["/*"],
      });
    }

    // ===== Cognito: User Pool Client (after CloudFront for callback URLs) =====
    const userPoolClient = userPool.addClient("FrontendClient", {
      userPoolClientName: `${PROJECT}-frontend`,
      generateSecret: false,
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [
          cognito.OAuthScope.OPENID,
          cognito.OAuthScope.EMAIL,
          cognito.OAuthScope.PROFILE,
        ],
        callbackUrls: [
          `https://${distribution.distributionDomainName}`,
          "http://localhost:3000",
        ],
        logoutUrls: [
          `https://${distribution.distributionDomainName}`,
          "http://localhost:3000",
        ],
      },
      authFlows: {
        userSrp: true,
      },
      supportedIdentityProviders: [
        cognito.UserPoolClientIdentityProvider.COGNITO,
      ],
    });

    // ===== Cognito: Hosted UI Customization (lake theme) =====
    const hostedUiCss = `
      .background-customizable { background: linear-gradient(135deg, #0c2a35 0%, #1a4a5a 40%, #2a6f84 100%); }
      .banner-customizable { background-color: #1a3a4a; }
      .logo-customizable { max-width: 180px; }
      .label-customizable { font-weight: 600; color: #1a3a4a; }
      .textDescription-customizable { color: #4b8fa6; }
      .idpDescription-customizable { color: #2a6f84; }
      .legalText-customizable { color: #6b7280; }
      .inputField-customizable { border: 1.5px solid #bed9e1; border-radius: 10px; padding: 10px 14px; color: #1a3a4a; }
      .inputField-customizable:focus { border-color: #4b8fa6; box-shadow: 0 0 0 3px rgba(75, 143, 166, 0.15); }
      .submitButton-customizable { background: linear-gradient(135deg, #2a6f84, #2b9ec5); border: none; border-radius: 12px; font-weight: 600; padding: 12px 24px; }
      .submitButton-customizable:hover { background: linear-gradient(135deg, #3e7f95, #3bb2dc); }
      .redirect-customizable { color: #2b9ec5; }
      .errorMessage-customizable { border-radius: 8px; }
    `;

    new cognito.CfnUserPoolUICustomizationAttachment(
      this,
      "HostedUiCustomization",
      {
        userPoolId: userPool.userPoolId,
        clientId: userPoolClient.userPoolClientId,
        css: hostedUiCss,
      }
    );

    // ===== Outputs =====
    new cdk.CfnOutput(this, "DataLakeBucketName", {
      value: dataLakeBucket.bucketName,
    });
    new cdk.CfnOutput(this, "ApiEndpoint", {
      value: api.url,
    });
    new cdk.CfnOutput(this, "FrontendUrl", {
      value: `https://${distribution.distributionDomainName}`,
      description: "Frontend URL (CloudFront)",
    });
    new cdk.CfnOutput(this, "UploadCsvCommand", {
      value: `aws s3 cp my-file.csv s3://${dataLakeBucket.bucketName}/raw/{table-name}/`,
      description: "Upload a CSV to raw/ for auto-conversion to Parquet",
    });
    new cdk.CfnOutput(this, "UploadParquetCommand", {
      value: `aws s3 cp my-file.parquet s3://${dataLakeBucket.bucketName}/tables/{table-name}/`,
      description: "Upload Parquet directly to tables/ for immediate crawling",
    });
    new cdk.CfnOutput(this, "QueryApiFunctionUrl", {
      value: queryApiFnUrl.url,
      description: "Lambda Function URL for Query API (no API GW timeout)",
    });
    new cdk.CfnOutput(this, "UserPoolId", {
      value: userPool.userPoolId,
      description: "Cognito User Pool ID",
    });
    new cdk.CfnOutput(this, "UserPoolClientId", {
      value: userPoolClient.userPoolClientId,
      description: "Cognito User Pool Client ID",
    });
    new cdk.CfnOutput(this, "CognitoDomain", {
      value: `${userPoolDomain.domainName}.auth.${this.region}.amazoncognito.com`,
      description: "Cognito Hosted UI domain",
    });
  }
}
