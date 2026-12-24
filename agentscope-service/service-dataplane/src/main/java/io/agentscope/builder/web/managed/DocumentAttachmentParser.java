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

import java.io.ByteArrayInputStream;
import java.util.Locale;
import java.util.Set;
import org.apache.tika.metadata.Metadata;
import org.apache.tika.metadata.TikaCoreProperties;
import org.apache.tika.parser.AutoDetectParser;
import org.apache.tika.parser.ParseContext;
import org.apache.tika.sax.BodyContentHandler;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Extract document text using the same Apache parsing stack as the native RAG readers. */
final class DocumentAttachmentParser {
    private static final Set<String> EXTENSIONS =
            Set.of(
                    "txt", "md", "csv", "json", "xml", "html", "htm", "pdf", "doc", "docx", "xls",
                    "xlsx", "ppt", "pptx", "rtf", "log", "yaml", "yml");
    private static final int MAX_CHARACTERS = 60000;

    String extract(String name, String mediaType, byte[] bytes) {
        String extension = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        if (!EXTENSIONS.contains(extension))
            throw new ResponseStatusException(
                    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
                    "Unsupported document type. Use text, PDF, Word, Excel or PowerPoint files.");
        var metadata = new Metadata();
        metadata.set(TikaCoreProperties.RESOURCE_NAME_KEY, name);
        var handler = new BodyContentHandler(MAX_CHARACTERS);
        try (var input = new ByteArrayInputStream(bytes)) {
            new AutoDetectParser().parse(input, handler, metadata, new ParseContext());
        } catch (Exception error) {
            throw new ResponseStatusException(
                    HttpStatus.UNPROCESSABLE_ENTITY,
                    "Document extraction failed or exceeded the text limit. Use a smaller,"
                            + " unencrypted document.",
                    error);
        }
        String text = handler.toString().strip();
        if (text.isBlank())
            throw new ResponseStatusException(
                    HttpStatus.UNPROCESSABLE_ENTITY,
                    "No readable text found. Scanned documents require OCR; upload page images to a"
                            + " vision model.");
        return text;
    }
}
