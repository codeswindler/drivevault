# syntax=docker/dockerfile:1.7
# collections-notification-service. Build from this directory:
#   docker build -t drivevault/notification-service services/collections-notification-service
# Builds with the checked-in Maven Wrapper, then runs the extracted (layered) jar on a
# JRE-only image as a non-root user.

FROM eclipse-temurin:21-jdk-alpine AS build
WORKDIR /src
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN chmod +x mvnw && ./mvnw -B -q dependency:go-offline
COPY src src
RUN ./mvnw -B -q -DskipTests package \
 && java -Djarmode=tools -jar target/*.jar extract --layers --launcher --destination /layers

FROM eclipse-temurin:21-jre-alpine
LABEL org.opencontainers.image.title="drivevault-notification-service" \
      org.opencontainers.image.source="https://github.com/codeswindler/drivevault"
RUN addgroup -S app -g 10001 && adduser -S app -u 10001 -G app
WORKDIR /app
COPY --from=build --chown=app:app /layers/dependencies/ ./
COPY --from=build --chown=app:app /layers/spring-boot-loader/ ./
COPY --from=build --chown=app:app /layers/snapshot-dependencies/ ./
COPY --from=build --chown=app:app /layers/application/ ./
USER 10001
EXPOSE 8090
ENV NOTIFICATIONS_BIND_ADDRESS=0.0.0.0 JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75 -XX:+ExitOnOutOfMemoryError"
ENTRYPOINT ["java", "org.springframework.boot.loader.launch.JarLauncher"]
