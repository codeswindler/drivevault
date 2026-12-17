package ke.drivevault.notifications;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.Architectures.layeredArchitecture;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;

/**
 * Enforces the hexagonal (ports and adapters) layering in the build, so it cannot
 * silently erode: the domain depends on nothing, the application layer only on the
 * domain, and adapters never on each other.
 */
@AnalyzeClasses(packages = "ke.drivevault.notifications", importOptions = ImportOption.DoNotIncludeTests.class)
class ArchitectureTest {

    @ArchTest
    static final ArchRule layers = layeredArchitecture().consideringOnlyDependenciesInLayers()
            .layer("Domain").definedBy("..domain..")
            .layer("Application").definedBy("..application..")
            .layer("Inbound adapters").definedBy("..adapter.in..")
            .layer("Outbound adapters").definedBy("..adapter.out..")
            .layer("Config").definedBy("..config..")
            .whereLayer("Domain").mayOnlyBeAccessedByLayers("Application", "Inbound adapters", "Outbound adapters", "Config")
            .whereLayer("Application").mayOnlyBeAccessedByLayers("Inbound adapters", "Outbound adapters", "Config")
            .whereLayer("Inbound adapters").mayNotBeAccessedByAnyLayer()
            .whereLayer("Outbound adapters").mayNotBeAccessedByAnyLayer();

    @ArchTest
    static final ArchRule domainIsFrameworkFree = noClasses().that().resideInAPackage("..domain..")
            .should().dependOnClassesThat().resideInAnyPackage("org.springframework..", "tools.jackson..", "jakarta..", "io.micrometer..", "java.sql..");

    @ArchTest
    static final ArchRule applicationIsFrameworkFree = noClasses().that().resideInAPackage("..application..")
            .should().dependOnClassesThat().resideInAnyPackage("org.springframework..", "tools.jackson..", "java.sql..");
}
