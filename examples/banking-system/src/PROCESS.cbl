       IDENTIFICATION DIVISION.
       PROGRAM-ID. BANKMAIN.
       ENVIRONMENT DIVISION.
       INPUT-OUTPUT SECTION.
       FILE-CONTROL.
           SELECT ACC-F ASSIGN TO "ACCIN"
               ORGANIZATION IS LINE SEQUENTIAL.
           SELECT TX-F ASSIGN TO "TXIN"
               ORGANIZATION IS LINE SEQUENTIAL.
           SELECT OUT-F ASSIGN TO "STOUT"
               ORGANIZATION IS LINE SEQUENTIAL.
       DATA DIVISION.
       FILE SECTION.
       FD  ACC-F.
       COPY ACCOUNT.
       FD  TX-F.
       COPY TXN.
       FD  OUT-F.
       COPY RESULTS.
       WORKING-STORAGE SECTION.
       01  WS-DONE PIC X VALUE "N".
       01  WS-STATUS PIC X(6).
       PROCEDURE DIVISION.
       100-MAIN.
           OPEN INPUT ACC-F TX-F OUTPUT OUT-F
           PERFORM UNTIL WS-DONE = "Y"
               READ ACC-F
                   AT END MOVE "Y" TO WS-DONE
                   NOT AT END PERFORM 200-TRANSACTION
               END-READ
           END-PERFORM
           READ TX-F
               AT END CONTINUE
               NOT AT END MOVE 12 TO RETURN-CODE
           END-READ
           CLOSE ACC-F TX-F OUT-F
           STOP RUN.
       200-TRANSACTION.
           READ TX-F
               AT END MOVE 12 TO RETURN-CODE
                   MOVE "Y" TO WS-DONE
                   EXIT PARAGRAPH
           END-READ
           MOVE "REJECT" TO WS-STATUS
           IF TX-ID = ACCT-ID AND TX-AMT IS NUMERIC
               AND ACCT-BAL IS NUMERIC
               AND (ACCT-KIND = "S" OR ACCT-KIND = "C")
               EVALUATE TX-KIND
                   WHEN "W"
                       CALL "WITHDRAW" USING ACCT-REC TX-REC
                           WS-STATUS
                   WHEN "D"
                       IF TX-AMT > ZERO
                           ADD TX-AMT TO ACCT-BAL
                             ON SIZE ERROR CONTINUE
                             NOT ON SIZE ERROR
                               MOVE "ACCEPT" TO WS-STATUS
                           END-ADD
                       END-IF
                   WHEN "I"
                       CALL "BANKINT" USING ACCT-REC WS-STATUS
                   WHEN "N"
                       MOVE "NOOP" TO WS-STATUS
               END-EVALUATE
           END-IF
           CALL "BANKSTMT" USING ACCT-REC WS-STATUS OUT-REC
           WRITE OUT-REC.
