/*
 * Copyright 2024-2026 the original author or authors.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
package io.agentscope.builder.web.managed;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.agentscope.harness.agent.filesystem.remote.store.InMemoryStore;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.poi.xslf.usermodel.XMLSlideShow;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class DocumentAttachmentParserTest {
    private final DocumentAttachmentParser parser = new DocumentAttachmentParser();

    @Test
    void extractsUtf8TextWithoutLosingChinese() {
        String text = "项目约定：部署后进行验收。";
        assertThat(
                        parser.extract(
                                "notes.md", "text/markdown", text.getBytes(StandardCharsets.UTF_8)))
                .contains(text);
    }

    @Test
    void extractsRealPdfWordAndSpreadsheetDocuments() throws Exception {
        try (var pdf = new PDDocument();
                var output = new ByteArrayOutputStream()) {
            var page = new PDPage();
            pdf.addPage(page);
            try (var stream = new PDPageContentStream(pdf, page)) {
                stream.beginText();
                stream.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 12);
                stream.newLineAtOffset(50, 700);
                stream.showText("PDF project fact 42");
                stream.endText();
            }
            pdf.save(output);
            assertThat(parser.extract("report.pdf", "application/pdf", output.toByteArray()))
                    .contains("PDF project fact 42");
        }
        try (var doc = new XWPFDocument();
                var output = new ByteArrayOutputStream()) {
            doc.createParagraph().createRun().setText("Word project fact 43");
            doc.write(output);
            assertThat(
                            parser.extract(
                                    "report.docx",
                                    "application/octet-stream",
                                    output.toByteArray()))
                    .contains("Word project fact 43");
        }
        try (var book = new XSSFWorkbook();
                var output = new ByteArrayOutputStream()) {
            book.createSheet("Facts")
                    .createRow(0)
                    .createCell(0)
                    .setCellValue("Sheet project fact 44");
            book.write(output);
            assertThat(
                            parser.extract(
                                    "report.xlsx",
                                    "application/octet-stream",
                                    output.toByteArray()))
                    .contains("Sheet project fact 44");
        }
    }

    @Test
    void extractsPresentationText() throws Exception {
        try (var slides = new XMLSlideShow();
                var output = new ByteArrayOutputStream()) {
            slides.createSlide().createTextBox().setText("Slide project fact 46");
            slides.write(output);
            assertThat(
                            parser.extract(
                                    "slides.pptx",
                                    "application/octet-stream",
                                    output.toByteArray()))
                    .contains("Slide project fact 46");
        }
    }

    @Test
    void rejectsUnsupportedEmptyAndExcessiveDocuments() {
        assertThatThrownBy(() -> parser.extract("bundle.zip", "application/zip", new byte[0]))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> parser.extract("empty.txt", "text/plain", new byte[0]))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(
                        () ->
                                parser.extract(
                                        "huge.txt",
                                        "text/plain",
                                        "long text "
                                                .repeat(10000)
                                                .getBytes(StandardCharsets.UTF_8)))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test
    @SuppressWarnings("unchecked")
    void resolvesDocumentsToTextAndImagesToNativeMultimodalContent() {
        var files = new SessionFileService(new InMemoryStore(), 100000);
        var document =
                files.upload(
                        "s",
                        "doc",
                        "note.txt",
                        "text/plain",
                        "Source fact 45".getBytes(StandardCharsets.UTF_8));
        var image = files.upload("s", "image", "photo.png", "image/png", new byte[] {1, 2, 3});
        var input =
                Map.<String, Object>of(
                        "input",
                        List.of(
                                Map.of(
                                        "role",
                                        "user",
                                        "content",
                                        List.of(
                                                Map.of(
                                                        "type",
                                                        "file",
                                                        "file_id",
                                                        document.get("file_id")),
                                                Map.of(
                                                        "type",
                                                        "file",
                                                        "file_id",
                                                        image.get("file_id"))))));
        var messages = (List<Map<String, Object>>) files.resolveInput("s", input).get("input");
        var blocks = (List<Map<String, Object>>) messages.get(0).get("content");
        assertThat(blocks.get(0).get("text")).asString().contains("note.txt", "Source fact 45");
        assertThat(blocks.get(1)).containsEntry("type", "image");
        assertThatThrownBy(() -> files.resolveInput("other", input))
                .isInstanceOf(ResponseStatusException.class);
    }
}
